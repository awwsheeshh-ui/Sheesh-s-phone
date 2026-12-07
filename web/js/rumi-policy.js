/* Rumi proactive policy — transparent, conservative, off by default.
 *
 * Phone usage does not prove studying or wasting time. This policy therefore:
 *  - only considers apps the USER labelled as "distracting" (or "study"). Unlabelled apps are neutral.
 *  - requires several consecutive samples over a threshold, inside a user-defined study window
 *    (or an active study session), before it even considers a nudge;
 *  - never nudges during quiet hours, a study-app foreground, paused state, cooldown, or past the
 *    daily limit;
 *  - always returns a human-readable explanation of why a nudge was (or wasn't) sent;
 *  - uses neutral, non-accusatory wording and never states that the user is "wasting time".
 */
(function () {
  'use strict';

  const LABELS = ['distracting', 'study', 'neutral'];
  const pad = n => String(n).padStart(2, '0');

  function defaultSettings() {
    return {
      version: 1, enabled: false, pausedUntil: 0,
      quiet: { enabled: true, start: 22, end: 7 },
      cooldownMin: 45, dailyLimit: 3,
      thresholdMin: 10, minSamples: 2, sampleWindowMin: 15,
      studyWindows: [],           // [{days:[0-6], start:'18:00', end:'20:00'}]
      labels: {},                 // { 'com.pkg': {label:'distracting'|'study'|'neutral', name:'Name'} }
      tone: 'gentle'
    };
  }

  function cleanSettings(v) {
    const d = defaultSettings(), s = v && typeof v === 'object' ? v : {};
    const int = (x, lo, hi, def) => { const n = Math.round(Number(x)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : def; };
    const time = (x, def) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(x)) ? String(x) : def);
    d.enabled = s.enabled === true;
    d.pausedUntil = Math.max(0, Number(s.pausedUntil) || 0);
    d.quiet = { enabled: s.quiet?.enabled !== false, start: int(s.quiet?.start, 0, 23, 22), end: int(s.quiet?.end, 0, 23, 7) };
    d.cooldownMin = int(s.cooldownMin, 10, 720, 45);
    d.dailyLimit = int(s.dailyLimit, 0, 12, 3);
    d.thresholdMin = int(s.thresholdMin, 3, 120, 10);
    d.minSamples = int(s.minSamples, 2, 6, 2);
    d.sampleWindowMin = int(s.sampleWindowMin, 5, 120, 15);
    d.studyWindows = (Array.isArray(s.studyWindows) ? s.studyWindows : []).slice(0, 14).map(w => ({
      days: (Array.isArray(w?.days) ? w.days : []).map(Number).filter(n => n >= 0 && n <= 6).slice(0, 7), start: time(w?.start, '18:00'), end: time(w?.end, '20:00')
    }));
    d.labels = {};
    if (s.labels && typeof s.labels === 'object') for (const [pkg, val] of Object.entries(s.labels).slice(0, 200)) {
      if (/^[A-Za-z0-9._]{1,200}$/.test(pkg) && LABELS.includes(val?.label)) d.labels[pkg] = { label: val.label, name: String(val.name || pkg).slice(0, 60) };
    }
    return d;
  }

  const minutesOf = hhmm => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
  function quietNow(date, q) {
    if (!q.enabled) return false; const h = date.getHours();
    return q.start === q.end ? true : q.start < q.end ? h >= q.start && h < q.end : h >= q.start || h < q.end;
  }
  function inStudyWindow(date, windows) {
    const m = date.getHours() * 60 + date.getMinutes();
    return windows.find(w => (!w.days.length || w.days.includes(date.getDay())) && (minutesOf(w.start) <= minutesOf(w.end) ? m >= minutesOf(w.start) && m < minutesOf(w.end) : m >= minutesOf(w.start) || m < minutesOf(w.end))) || null;
  }

  /**
   * Fold usage samples into per-package minutes with labels applied.
   * samples: [{at, packages:[{pkg, ms}]}] — each sample is "foreground time in the last windowMin".
   * Returns { perPackage:{pkg:{label,name,samplesOver,lastMin}}, ... } for labelled apps only.
   */
  function aggregateUsage(samples, labels, thresholdMin) {
    const per = {};
    (Array.isArray(samples) ? samples : []).forEach(s => (s.packages || []).forEach(p => {
      const info = labels[p.pkg]; if (!info || info.label === 'neutral') return; // unlabelled = neutral = ignored
      const min = (Number(p.ms) || 0) / 60000;
      const e = per[p.pkg] || (per[p.pkg] = { pkg: p.pkg, label: info.label, name: info.name, samplesOver: 0, samples: 0, lastMin: 0 });
      e.samples++; e.lastMin = Math.round(min); if (min >= thresholdMin) e.samplesOver++;
    }));
    return per;
  }

  /**
   * Decide whether to send a nudge.
   * input: { now:Date, settings, state:{lastNudgeAt, sentToday:{date,count}}, samples, studySession:{endsAt}|null }
   * returns { send:boolean, reasons:[codes], explanation:string, nudge?:{text, mood, actions, dedupeKey, package} }
   */
  function evaluate({ now = new Date(), settings, state = {}, samples = [], studySession = null, usageAvailable = true }) {
    const s = cleanSettings(settings), t = now.getTime();
    const no = (code, why) => ({ send: false, reasons: [code], explanation: why });
    if (!s.enabled) return no('disabled', 'Proactive nudges are off.');
    if (s.pausedUntil > t) return no('paused', `Nudges are paused until ${new Date(s.pausedUntil).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.`);
    if (quietNow(now, s.quiet)) return no('quiet_hours', `It’s inside your quiet hours (${pad(s.quiet.start)}:00–${pad(s.quiet.end)}:00).`);
    if (!usageAvailable) return no('no_usage_access', 'Usage Access isn’t granted, so I can’t see which apps are open.');
    const day = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const sent = state.sentToday?.date === day ? Number(state.sentToday.count) || 0 : 0;
    if (sent >= s.dailyLimit) return no('daily_limit', `I’ve already sent ${sent} of ${s.dailyLimit} nudges today.`);
    if (state.lastNudgeAt && t - state.lastNudgeAt < s.cooldownMin * 60000) return no('cooldown', `My last nudge was less than ${s.cooldownMin} minutes ago.`);
    const window = inStudyWindow(now, s.studyWindows);
    const session = studySession && Number(studySession.endsAt) > t ? studySession : null;
    if (!window && !session) return no('outside_study_time', 'You’re not in a study window or study session, so I won’t comment on app use.');
    const recent = (Array.isArray(samples) ? samples : []).filter(x => t - x.at <= s.sampleWindowMin * 60000 * s.minSamples + 60000).slice(-s.minSamples);
    if (recent.length < s.minSamples) return no('not_enough_samples', 'I need a few more usage samples before saying anything.');
    // If the most recent sample shows a study-labelled app dominating, stay quiet.
    const last = recent[recent.length - 1];
    const studyMs = (last.packages || []).filter(p => s.labels[p.pkg]?.label === 'study').reduce((a, p) => a + (Number(p.ms) || 0), 0);
    const distMs = (last.packages || []).filter(p => s.labels[p.pkg]?.label === 'distracting').reduce((a, p) => a + (Number(p.ms) || 0), 0);
    if (studyMs >= distMs && studyMs > 0) return no('study_app_active', 'A study app you labelled is in use right now.');
    const per = aggregateUsage(recent, s.labels, s.thresholdMin);
    const hit = Object.values(per).filter(e => e.label === 'distracting' && e.samplesOver >= s.minSamples).sort((a, b) => b.lastMin - a.lastMin)[0];
    if (!hit) return no('below_threshold', 'None of the apps you labelled as distracting crossed your threshold.');
    const where = session ? 'your study session' : `your ${window.start}–${window.end} study window`;
    const explanation = `You labelled ${hit.name} as “distracting”. It was in use for about ${hit.lastMin} of the last ${s.sampleWindowMin} minutes, in ${recent.length} checks in a row (your threshold is ${s.thresholdMin} min), during ${where}. ` +
      `Usage can’t tell me what you were actually doing, so this is only a prompt. Cooldown ${s.cooldownMin} min · ${sent + 1} of ${s.dailyLimit} nudges today.`;
    const lines = [
      `Quick check-in: ${hit.name} has been open a while. Want to start a short study block, or are you good?`,
      `Hey, it’s ${where.replace('your ', 'during your ')}. Shall I set a 25-minute session, or snooze me?`
    ];
    const hour = `${day}T${pad(now.getHours())}`;
    return { send: true, reasons: ['distracting_label_threshold'], explanation, nudge: { text: lines[sent % lines.length].slice(0, 200), mood: 'idle', actions: ['start_study', 'dismiss', 'pause_nudges'], dedupeKey: `distraction:${hit.pkg}:${hour}`, package: hit.pkg } };
  }

  const api = { LABELS, defaultSettings, cleanSettings, quietNow, inStudyWindow, aggregateUsage, evaluate };
  if (typeof window !== 'undefined') window.RumiPolicy = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
