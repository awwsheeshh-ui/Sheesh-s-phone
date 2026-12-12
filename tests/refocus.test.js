import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = p => readFileSync(p, 'utf8');
const MIN = 60000;

function load(seed, plugin) {
  const store = new Map(), listeners = {}, timers = [];
  if (seed) store.set('shytphone:guest:shytphone-refocus-v1', JSON.stringify(seed));
  const el = () => ({ innerHTML: '', value: '', classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], setAttribute() {}, removeAttribute() {}, click() {}, getContext: () => ({}), toDataURL: () => 'data:image/webp;base64,AA' });
  const root = { ...el(), addEventListener: (t, f) => { listeners[t] = f; }, contains: () => true };
  const context = {
    document: { getElementById: id => (id === 'refocusView' ? root : null), addEventListener() {}, createElement: () => el(), body: { appendChild() {} }, hidden: false },
    window: {}, navigator: {}, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
    setInterval: () => 1, clearInterval() {}, setTimeout: f => { timers.push(f); return timers.length; }, clearTimeout() {}, Date, Math, JSON, Promise, URL: {}, Image: function () {}
  };
  context.window.document = context.document;
  if (plugin) context.window.Capacitor = { Plugins: { Refocus: plugin } };
  runInNewContext(read('web/js/refocus.js'), context);
  const click = (act, arg = '') => listeners.click({ target: { closest: () => ({ dataset: { act, arg }, classList: { contains: () => false }, tagName: 'DIV' }) } });
  const flush = () => { while (timers.length) timers.shift()(); };
  return { api: context.window.ShytphoneRefocus, root, store, click, flush };
}

test('formats durations and clocks', () => {
  const { _test: t } = load().api;
  assert.equal(t.fmtDur(0), '0m');
  assert.equal(t.fmtDur(45_000), '45s');
  assert.equal(t.fmtDur(31 * MIN), '31m');
  assert.equal(t.fmtDur(4 * 60 * MIN), '4h');
  assert.equal(t.fmtDur(203 * MIN), '3h 23m');
  assert.equal(t.fmtClock(65_000), '01:05');
  assert.equal(t.fmtClock(3_725_000), '1:02:05');
});

test('schedule windows handle weekdays, midnight crossing and pauses', () => {
  const { _test: t } = load().api;
  const mon = new Date(2026, 11, 7, 19, 0).getTime(); // Mon 7 Dec 2026, 19:00
  const evening = { enabled: true, from: 18 * 60, to: 20 * 60, days: [1, 2, 3, 4, 5], pausedUntil: 0 };
  assert.equal(t.scheduleActiveAt(evening, mon), mon + 60 * MIN);
  assert.equal(t.scheduleActiveAt({ ...evening, days: [2] }, mon), 0);
  assert.equal(t.scheduleActiveAt({ ...evening, enabled: false }, mon), 0);
  assert.equal(t.scheduleActiveAt({ ...evening, pausedUntil: mon + 1 }, mon), 0);
  const night = { enabled: true, from: 22 * 60, to: 6 * 60, days: [1], pausedUntil: 0 }; // Monday night
  assert.ok(t.scheduleActiveAt(night, new Date(2026, 11, 7, 23, 0).getTime()) > 0);
  assert.ok(t.scheduleActiveAt(night, new Date(2026, 11, 8, 5, 0).getTime()) > 0, 'still on after midnight');
  assert.equal(t.scheduleActiveAt(night, new Date(2026, 11, 8, 7, 0).getTime()), 0);
  const next = t.nextScheduleStart({ ...evening }, new Date(2026, 11, 7, 20, 30).getTime());
  assert.equal(new Date(next).getDate(), 8);
  assert.equal(new Date(next).getHours(), 18);
});

test('timer, stopwatch and pomodoro sessions are built and measured correctly', () => {
  const { _test: t } = load().api;
  const base = { tag: 'Study', ultra: { strict: true }, timer: { mode: 'timer', focusMin: 25, breaks: 2, breakMin: 5, pomoFocus: 25, pomoBreak: 5, pomoRounds: 3 } };
  const now = 1_000_000_000;
  const timer = t.buildSession(base, now);
  assert.equal(timer.endsAt, now + 25 * MIN);
  assert.equal(t.sessionFocusMs(timer, now + 10 * MIN), 10 * MIN);
  const sw = t.buildSession({ ...base, timer: { ...base.timer, mode: 'stopwatch' } }, now);
  assert.equal(sw.endsAt, 0);
  assert.equal(sw.ultra.strict, false, 'strict mode is not allowed for a stopwatch');
  const pomo = t.buildSession({ ...base, timer: { ...base.timer, mode: 'pomodoro' } }, now);
  assert.equal(pomo.phases.length, 5, '3 focus rounds with 2 breaks');
  assert.equal(pomo.endsAt, now + (3 * 25 + 2 * 5) * MIN);
  assert.equal(t.sessionFocusMs(pomo, now + 30 * MIN), 25 * MIN, 'the 5 min break does not count');
  const paused = { ...timer, paused: true, pausedAt: now + 8 * MIN };
  assert.equal(t.sessionFocusMs(paused, now + 20 * MIN), 8 * MIN, 'paused time is frozen');
});

test('native config carries everything the Kotlin engine reads', () => {
  const { api } = load();
  const t = api._test, S = t.normalize({});
  S.blocked = ['com.instagram.android'];
  S.limits = [{ pkg: 'com.google.android.youtube', limitMin: 90, strict: true, emergency: 2 }];
  S.shorts = { youtube: true, instagram: false, ytFirst: true, igFirst: false };
  S.web = { browsers: false, adult: true, study: false, allowed: [] };
  S.protect = { uninstall: false, split: true, floating: false };
  S.sites = ['reddit.com'];
  S.schedules = [{ id: 's1', name: 'Evening', enabled: true, from: 1080, to: 1200, days: [1, 2], blocked: ['a.b'], strict: true }];
  S.active = t.buildSession({ tag: 'Study', ultra: { strict: true, blockHome: true }, timer: S.timer }, 5000);
  const cfg = t.buildNativeConfig(S, 6000);
  assert.equal(cfg.session.active, true);
  assert.equal(cfg.session.strict, true);
  assert.deepEqual(cfg.session.blocked, ['com.instagram.android']);
  assert.equal(cfg.shorts.youtube, true);
  assert.equal(cfg.shorts.ytFirst, true);
  assert.equal(cfg.web.adult, true);
  assert.equal(cfg.protect.split, true);
  assert.equal(cfg.limits[0].limitMs, 90 * MIN);
  assert.deepEqual(cfg.sites, ['reddit.com']);
  assert.equal(cfg.schedules[0].from, 1080);
  S.active.paused = true;
  assert.ok(t.buildNativeConfig(S, 6000).session.breakUntil > 6000, 'pausing lifts blocking natively');
  S.active = null;
  assert.equal(t.buildNativeConfig(S, 6000).session.active, false);
});

test('focus totals roll up per day and include a running session', () => {
  const { _test: t } = load().api;
  const S = t.normalize({});
  const day = new Date(2026, 11, 7, 10, 0).getTime();
  S.sessions = [{ start: day, focusMs: 20 * MIN }, { start: day + 3600_000, focusMs: 11 * MIN }];
  S.active = { start: day + 7200_000, mode: 'stopwatch', endsAt: 0, offMs: 0, breakUntil: 0, paused: false };
  const by = t.focusByDay(S, day + 7200_000 + 5 * MIN);
  assert.equal(Object.values(by)[0], 36 * MIN);
});

test('the home screen renders and the start sheet is reachable', () => {
  const { api, root } = load({ onboarded: true });
  api.open();
  assert.match(root.innerHTML, /Screen Time/);
  assert.match(root.innerHTML, /Start focus timer/);
  assert.match(root.innerHTML, /Stamp Book/);
  assert.equal(api.back(), false, 'back from the top level lets the launcher close the app');
  api.close();
});

test('Re-Focus is wired into the launcher, manifest and native plugin registry', () => {
  const html = read('web/index.html'), app = read('web/js/app.js');
  assert.ok(html.includes('data-open="refocus"') && html.includes('id="refocusView"'));
  assert.ok(html.includes('/js/refocus.js') && html.includes('/css/refocus.css') && html.includes('/js/refocus-fx.js'));
  assert.ok(existsSync('web/js/refocus-fx.js'));
  assert.ok(app.includes('ShytphoneRefocus?.locked'), 'closeApp refuses to exit a running session');
  assert.ok(read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/RefocusPlugin.kt').includes('fun openAppSettings'));
  assert.ok(existsSync('web/js/refocus.js') && existsSync('web/css/refocus.css'));
  assert.ok(app.includes("name === 'refocus'") && app.includes('ShytphoneRefocus?.back'));
  assert.equal((app.match(/goalsView, refocusView, recordsView/g) || []).length, 3, 'open/close/back view lists include Re-Focus');
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  for (const piece of ['.RefocusAccessibilityService', '.RefocusBlockActivity', '.RefocusReminderActivity', '.RefocusDeviceAdminReceiver', '<queries>']) {
    assert.ok(manifest.includes(piece), 'manifest declares ' + piece);
  }
  assert.ok(read('android/app/src/main/java/com/awwsheeshh/sheeshsphone/MainActivity.kt').includes('RefocusPlugin::class.java'));
  for (const f of ['xml/refocus_accessibility_config.xml', 'xml/refocus_device_admin.xml']) assert.ok(existsSync('android/app/src/main/res/' + f));
  const strings = read('android/app/src/main/res/values/strings.xml');
  assert.ok(strings.includes('refocus_accessibility_description') && strings.includes('refocus_device_admin_description'));
});

test('axis scale picks 3 even intervals (45m / 15h style labels)', () => {
  const { _test: t } = load().api;
  assert.equal(t.niceScale(37 * MIN).step, 15 * MIN);
  assert.equal(t.niceScale(13 * 3600_000).step, 5 * 3600_000);
  assert.equal(t.niceScale(1).step, 5 * MIN);
});

test('old saved data migrates (allowFirst -> per-app flags) and gains new fields', () => {
  const { _test: t } = load().api;
  const n = t.normalize({ shorts: { youtube: true, instagram: false, allowFirst: true }, limits: [{ pkg: 'a', limitMin: 30 }] });
  assert.equal(n.shorts.ytFirst, true);
  assert.equal(n.shorts.igFirst, true);
  assert.equal(JSON.stringify(n.web.allowed), '[]');
  assert.equal(n.protect.split, false);
  assert.equal(n.limits.length, 1);
});

test('schedule config carries alarm + break fields and has six alarm posters', () => {
  const { _test: t } = load().api;
  const S = t.normalize({});
  S.schedules = [{ id: 's', name: 'Eve', enabled: true, from: 1080, to: 1200, days: [1], blocked: [], alarmOn: true, alarmPoster: 3, breakUntil: 99 }];
  const c = t.buildNativeConfig(S, 1).schedules[0];
  assert.equal(JSON.stringify(c.alarm), JSON.stringify({ on: true, poster: 3 }));
  assert.equal(c.breakUntil, 99);
  assert.equal(t.POSTERS().length, 6);
});

const seed = (extra = {}) => ({ onboarded: true, ...extra });
const FIXED = new Date(2026, 11, 7, 10, 0).getTime();

test('session names follow the time of day', () => {
  const { _test: t } = load().api;
  assert.equal(t.sessionName(new Date(2026, 11, 7, 7).getTime()), 'Morning session');
  assert.equal(t.sessionName(new Date(2026, 11, 7, 14).getTime()), 'Afternoon session');
  assert.equal(t.sessionName(new Date(2026, 11, 7, 19).getTime()), 'Evening session');
  assert.equal(t.sessionName(new Date(2026, 11, 7, 23).getTime()), 'Night session');
  assert.equal(t.sessionName(new Date(2026, 11, 7, 2).getTime()), 'Night session');
});

test('achievements and streaks are computed from sessions and stamps', () => {
  const { _test: t } = load().api, S = t.normalize({});
  const day = 86400000, base = new Date(2026, 11, 1, 10).getTime();
  S.sessions = [0, 1, 2, 4].map(i => ({ start: base + i * day, focusMs: 30 * 60000 }));
  assert.equal(t.longestStreak(S), 3);
  const f1 = t.achievementState(t.ACHIEVEMENTS().find(a => a.id === 'f1'), S);
  assert.equal(f1.done, true);
  const s7 = t.achievementState(t.ACHIEVEMENTS().find(a => a.id === 's7'), S);
  assert.equal(s7.done, false);
  assert.ok(s7.frac > 0.4 && s7.frac < 0.5);
  S.stamps = [{}];
  assert.equal(t.achievementState(t.ACHIEVEMENTS().find(a => a.id === 'p1'), S).done, true);
});

test('weekly report waits for a full week, then summarizes last week', () => {
  const { _test: t } = load().api, S = t.normalize({});
  const now = new Date(2026, 11, 9, 12).getTime();           // Wed 9 Dec
  assert.equal(t.weeklyReport(S, now), null);
  S.sessions = [{ start: new Date(2026, 11, 1, 10).getTime(), focusMs: 60 * 60000, tag: 'Study' }, { start: new Date(2026, 11, 2, 10).getTime(), focusMs: 30 * 60000, tag: 'Work' }];
  const r = t.weeklyReport(S, now);
  assert.equal(r.total, 90 * 60000);
  assert.equal(r.sessions, 2);
  assert.equal(r.topTag, 'Study');
  assert.equal(t.weeklyReport({ ...S, sessions: [{ start: new Date(2026, 11, 8, 10).getTime(), focusMs: 6e4, tag: 'x' }] }, now), null);
});

test('first run shows a permissions-only setup (no mascot chatter)', () => {
  const { api, root } = load(null, { getStatus: async () => ({ native: true, usageAccess: false, accessibility: false }) });
  api.open();
  assert.match(root.innerHTML, /Allow blocking/);
  assert.match(root.innerHTML, /Accessibility service/);
  assert.doesNotMatch(root.innerHTML, /rf-bubble/);
  const ob = api._test.OB();
  assert.equal(JSON.stringify(ob.map(o => o.key)), JSON.stringify(['accessibility', 'usage', 'notif', 'admin', 'camera']));
  assert.equal(JSON.stringify(ob.filter(o => o.required).map(o => o.key)), JSON.stringify(['accessibility', 'usage']));
});

test('a running focus session cannot be left; stopping it goes review -> ring -> camera', () => {
  const h = load(seed());
  h.api.open();
  h.click('openStart'); h.click('toUltra'); h.click('startNow');
  assert.match(h.root.innerHTML, /rf-stage/);
  assert.equal(h.api.locked(), true);
  assert.equal(h.api.back(), true, 'back is swallowed while focusing');
  assert.match(h.root.innerHTML, /rf-stage/, 'still on the timer screen');
  h.api._test.state().active.start -= 130000;
  h.click('pause');
  assert.match(h.root.innerHTML, /Stop Focus/);
  assert.match(h.root.innerHTML, /Resume/);
  h.click('stopAsk'); h.click('stopNow');
  assert.match(h.root.innerHTML, /rf-splash/);
  assert.equal(h.api.locked(), false);
  h.flush();
  assert.match(h.root.innerHTML, /Total focus/);
  assert.match(h.root.innerHTML, /Session name|rf-revhead/);
  h.click('saveReview');
  assert.match(h.root.innerHTML, /Great start|Keep going|Daily goal reached/);
  const st = h.api._test.state();
  assert.equal(st.sessions.length, 1);
  assert.match(st.sessions[0].name, /session$/);
  h.click('ringNext');
  assert.match(h.root.innerHTML, /rfVideo/);
});

test('deleting a finished session discards it', () => {
  const h = load(seed());
  h.api.open(); h.click('openStart'); h.click('toUltra'); h.click('startNow');
  h.api._test.state().active.start -= 130000;
  h.click('stopAsk'); h.click('stopNow'); h.flush();
  h.click('deleteReview');
  assert.equal(h.api._test.state().sessions.length, 0);
  assert.match(h.root.innerHTML, /Start focus timer/);
});

test('sound + theme engine loads without audio hardware and lists Regain-style content', () => {
  const ctx = { window: {}, Math, Date, Promise, setTimeout, clearTimeout, setInterval, clearInterval, console };
  runInNewContext(read('web/js/refocus-fx.js'), ctx);
  const FX = ctx.window.RefocusFX;
  for (const n of ['ding', 'sparkle', 'bell', 'success', 'shutter', 'stamp', 'thud', 'whoosh', 'pause', 'resume']) assert.ok(FX.sfxNames().includes(n), n);
  assert.doesNotThrow(() => FX.sfx('ding'));
  assert.equal(FX.musicList.map(m => m[0]).includes('lofi'), true);
  assert.ok(FX.themes.length >= 6);
  for (const t of FX.themes) assert.match(FX.themeHtml(t.id), /class="th /);
  assert.match(FX.themeHtml('aurora'), /class="au"/);
});
