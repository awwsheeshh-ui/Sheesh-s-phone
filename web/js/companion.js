/* Shytphone floating companion — controller.
 *
 * Depends on (loaded first):  companion-art.js   (layered SVG character)
 *                             companion-brain.js (personality / state engine)
 * Styles:                      css/companion.css
 *
 * Responsibilities: DOM, drag / tap / long-press, interaction menu, sleeping
 * pod sequences, speech bubbles, notification + inactivity reactions, settings
 * card, persistence. All listeners are attached exactly once; all timers are
 * paused while the page is hidden, the companion is disabled or the
 * notification shade covers her.
 */
(() => {
'use strict';
if (window.__shyCompanionLoaded || !document.body) return;
const Art = window.ShytCompanionArt, Brain = window.ShytCompanionBrain;
if (!Art || !Brain) { console.warn('Companion modules are missing; companion disabled.'); return; }
window.__shyCompanionLoaded = true;

/* ------------------------------------------------ one Rumi: native delegation */
// On Android the canonical Rumi is the native floating overlay. Drawing the
// in-app character there would put a second, independently animated Rumi on
// screen inside Sheesh's Lyf and every other view — with its own wardrobe,
// size, position, opacity and mood — which is exactly the duplicate this
// module must not create. Instead of rendering anything, it becomes a thin
// controller for the one native companion, so identity, appearance,
// preferences and runtime state have a single source of truth.
const platform = window.SheeshPlatform;
const nativeRumi = platform?.isNativeAndroid && platform?.rumiOverlay?.isSupported?.() ? platform.rumiOverlay : null;
if (nativeRumi) { installNativeCompanion(nativeRumi); return; }

function installNativeCompanion(api) {
  const sel = id => document.getElementById(id);
  const ui = { enabled: sel('scEnabled'), random: sel('scRandom'), bubbles: sel('scBubbles'), reset: sel('scReset'), sleep: sel('scSleep'), wake: sel('scWake'), status: sel('scStatus'), freq: Array.from(document.querySelectorAll('[data-sc-freq]')) };
  const setToggle = (b, on) => { if (!b) return; b.classList.toggle('is-on', !!on); b.setAttribute('aria-checked', String(!!on)); };
  // "How often she acts up on her own" is the native animation intensity.
  const FREQ_TO_INTENSITY = { calm: 'calm', normal: 'normal', chatty: 'lively' };
  const INTENSITY_TO_FREQ = { calm: 'calm', normal: 'normal', lively: 'chatty' };
  const MOODS = new Set([...Brain.MOODS, 'yawn', 'eating', 'dance', 'focused']);
  const state = { running: false, hidden: false, sleeping: false, bubbles: true, random: true, frequency: 'normal', canDraw: false };
  let destroyed = false;
  let statusText = '';

  function syncSettings() {
    const enabled = state.running && !state.hidden;
    setToggle(ui.enabled, enabled); setToggle(ui.random, state.random); setToggle(ui.bubbles, state.bubbles);
    ui.freq.forEach(b => { const on = b.dataset.scFreq === state.frequency; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = !enabled; });
    if (ui.random) ui.random.disabled = !enabled;
    if (ui.bubbles) ui.bubbles.disabled = !enabled;
    if (ui.reset) ui.reset.disabled = !enabled;
    if (ui.sleep) ui.sleep.disabled = !enabled || state.sleeping;
    if (ui.wake) ui.wake.disabled = !enabled || !state.sleeping;
    if (ui.status) ui.status.textContent = statusText || (!state.running
      ? (state.canDraw ? 'Floating Rumi is switched off.' : 'Allow the overlay permission to float Rumi.')
      : state.hidden ? 'Hiding — tap the toggle to bring her back.'
      : state.sleeping ? 'Asleep in her capsule — tap her to wake her.'
      : 'Awake and floating around.');
  }

  async function refresh() {
    if (destroyed) return;
    try {
      const [s, c] = await Promise.all([api.getStatus(), api.getContextSettings ? api.getContextSettings() : {}]);
      if (destroyed) return;
      state.running = !!s?.running; state.hidden = !!s?.hidden; state.sleeping = !!s?.sleeping;
      state.bubbles = s?.speechBubbles !== false; state.canDraw = !!s?.canDrawOverlays;
      state.random = c?.randomBehaviour !== false;
      state.frequency = INTENSITY_TO_FREQ[c?.animationIntensity] || 'normal';
      statusText = '';
    } catch (_) { /* keep the last known state */ }
    syncSettings();
  }

  async function setEnabled(on) {
    if (!on) { await api.setHidden(true); await refresh(); return; }
    if (!state.running) {
      const res = await api.startFloating();
      if (res?.needsOverlayPermission) { statusText = 'Allow the overlay permission to float Rumi.'; await api.openOverlaySettings(); await refresh(); return; }
    } else {
      await api.setHidden(false);
    }
    await refresh();
  }

  async function setOption(k, v) {
    if (k === 'enabled') return setEnabled(!!v);
    if (k === 'bubbles') { await api.updateConfig({ speechBubbles: !!v }); return refresh(); }
    if (k === 'random') { await api.updateContextSettings({ randomBehaviour: !!v }); return refresh(); }
    if (k === 'frequency') { await api.updateContextSettings({ animationIntensity: FREQ_TO_INTENSITY[v] || 'normal' }); return refresh(); }
  }

  const react = (mood, message, ms) => api.react ? api.react({ mood: MOODS.has(mood) ? mood : undefined, message: String(message || ''), durationMs: ms }) : Promise.resolve({ ok: false });
  const removeStatusListener = api.addStatusListener ? api.addStatusListener(() => { refresh(); }) : () => {};

  ui.enabled?.addEventListener('click', () => setOption('enabled', !(state.running && !state.hidden)));
  ui.random?.addEventListener('click', () => setOption('random', !state.random));
  ui.bubbles?.addEventListener('click', () => setOption('bubbles', !state.bubbles));
  ui.freq.forEach(b => b.addEventListener('click', () => setOption('frequency', b.dataset.scFreq)));
  ui.reset?.addEventListener('click', () => api.resetPosition());
  ui.sleep?.addEventListener('click', () => api.performAction('sleep').then(refresh));
  ui.wake?.addEventListener('click', () => api.performAction('wake').then(refresh));

  window.ShytphoneCompanion = {
    native: true,
    // Appearance and identity live in the native Home profile; these stay as
    // no-ops so existing callers keep working without touching the overlay.
    configureProfile() {}, setWardrobeOverlay() {},
    show: () => setEnabled(true),
    hide: () => setEnabled(false),
    peek: () => setEnabled(false),
    sleep: () => api.performAction('sleep').then(refresh),
    wake: () => api.performAction('wake').then(refresh),
    say: (text, ms) => react(undefined, text, ms),
    reactToDailyEvent: (mood, text) => react(mood || 'happy', text, 2600),
    setMood: (m, ms) => MOODS.has(m) ? react(m, '', ms || 2800) : Promise.resolve({ ok: false }),
    resetPosition: () => api.resetPosition(),
    setOption,
    refresh,
    destroy() { destroyed = true; removeStatusListener(); delete window.ShytphoneCompanion; window.__shyCompanionLoaded = false; },
    getState: () => ({ native: true, opts: { enabled: state.running && !state.hidden, random: state.random, bubbles: state.bubbles, frequency: state.frequency }, sleeping: state.sleeping, peeking: false, mood: 'idle', busy: false, position: null }),
    expressions: Art.EXPRESSIONS.slice(),
    element: null
  };
  refresh();
}

/* ------------------------------------------------------------------ storage */
const tg = window.Telegram?.WebApp;
const uid = Number(tg?.initDataUnsafe?.user?.id) || 0;
const scope = uid > 0 ? 'shytphone:user:' + uid + ':' : 'shytphone:guest:';
const KEY = scope + 'shytphone-companion-v2';
const DEFAULTS = () => ({ v: 2, opts: { enabled: true, random: true, bubbles: true, frequency: 'normal' }, pos: null, sleeping: false, sleepAt: 0, peeking: false, brain: null, lastSeen: 0 });
const readJSON = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (_) { return null; } };
function loadData() {
  const d = DEFAULTS(), saved = readJSON(KEY);
  if (saved && typeof saved === 'object') {
    Object.assign(d.opts, Object.fromEntries(Object.entries(saved.opts || {}).filter(([k, v]) => k in d.opts && typeof v === typeof d.opts[k])));
    if (!['calm', 'normal', 'chatty'].includes(d.opts.frequency)) d.opts.frequency = 'normal';
    const p = saved.pos;
    if (p && (p.edge === 'l' || p.edge === 'r') && Number.isFinite(p.yr)) d.pos = { edge: p.edge, yr: Math.max(0, Math.min(1, p.yr)) };
    d.sleeping = saved.sleeping === true; d.sleepAt = Number(saved.sleepAt) || 0;
    d.peeking = saved.peeking === true; d.brain = saved.brain || null; d.lastSeen = Number(saved.lastSeen) || 0;
  } else {
    // One-time migration from the first (v1) companion's preferences.
    const old = readJSON(scope + 'shytphone-companion-options-v1') || readJSON('shytphone-companion-options-v1');
    if (old && typeof old === 'object') for (const k of ['enabled', 'random', 'bubbles']) if (typeof old[k] === 'boolean') d.opts[k] = old[k];
  }
  return d;
}
const data = loadData();
const RUMI_HOME_PROFILE_KEY = scope + 'shytphone-rumi-home-profile-v1';
let rumiHomeProfile = readJSON(RUMI_HOME_PROFILE_KEY) || { rumiName: 'Rumi', userName: '', useUserName: true, personalities: ['playful', 'sweet'], intensity: 3 };
let saveT = 0;
function persist() { clearTimeout(saveT); saveT = 0; data.brain = brain.serialize(); data.lastSeen = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) {} }
const save = () => { if (!saveT) saveT = setTimeout(persist, 400); };

/* -------------------------------------------------------------------- brain */
const brain = Brain.create({ frequency: data.opts.frequency, state: data.brain });
brain.setPersonalities?.(rumiHomeProfile.personalities);
const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;

/* --------------------------------------------------------------------- DOM */
const POD_SVG = '<svg viewBox="0 0 100 100" aria-hidden="true"><g class="pod-base"><path d="M10 54A40 40 0 0 0 90 54Z" fill="#fbf8f8" stroke="#4a3a3d" stroke-width="3" stroke-linejoin="round"/><path d="M64 90A40 40 0 0 0 90 54L74 60Z" fill="#e9dfe2" opacity=".7"/><ellipse cx="50" cy="54" rx="40" ry="9" fill="#5b3a42" stroke="#4a3a3d" stroke-width="3"/><ellipse cx="50" cy="55" rx="31" ry="6" fill="#f6b8c6"/><ellipse class="pod-glow" cx="50" cy="54" rx="36" ry="8" fill="#fff0f4" opacity=".85"/></g><g class="pod-lid"><path d="M10 54A40 40 0 0 1 90 54A40 9 0 0 1 10 54Z" fill="#ea4a4f" stroke="#4a3a3d" stroke-width="3" stroke-linejoin="round"/><path d="M19 40A34 34 0 0 1 44 20" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".45"/><path d="M10 54A40 9 0 0 0 90 54" fill="none" stroke="#3a2f33" stroke-width="5" stroke-linecap="round"/><circle cx="50" cy="63" r="9.5" fill="#fff" stroke="#3a2f33" stroke-width="3"/><circle class="pod-led" cx="50" cy="63" r="4.6" stroke="#3a2f33" stroke-width="1.6"/></g></svg>';
const BOW_SVG = '<svg viewBox="0 0 40 40" aria-hidden="true"><g stroke="#6b463f" stroke-width="2.2" stroke-linejoin="round"><path d="M19 19C12 9 4 11 4 19C4 28 13 28 19 21Z" fill="#f49bb4"/><path d="M21 19C28 9 36 11 36 19C36 28 27 28 21 21Z" fill="#f49bb4"/><ellipse cx="20" cy="20" rx="4" ry="4" fill="#ea7d9d"/></g></svg>';
const ICON = {
  dance: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  play: '<circle cx="12" cy="12" r="8"/><path d="M4.6 9.5C9 10 14 14 15 19.6M8 4.6c.5 4 3.5 8 11.4 9"/>',
  pet: '<ellipse cx="12" cy="16.5" rx="5" ry="3.8"/><circle cx="5.5" cy="11" r="1.9"/><circle cx="9.5" cy="6.8" r="1.9"/><circle cx="14.5" cy="6.8" r="1.9"/><circle cx="18.5" cy="11" r="1.9"/>',
  hug: '<path d="M12 20s-7-4.6-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.400-7 10-7 10z"/>',
  feed: '<path d="M12 21c-4-2-6.200-6-6-9 .1-2 2.200-3 6-3s5.900 1 6 3c.2 3-2 7-6 9z"/><path d="M8.500 8.500 12 5l3.500 3.500M12 5V3"/>',
  sleep: '<path d="M20 14.500A8 8 0 1 1 9.500 4a6.500 6.500 0 0 0 10.500 10.500z"/>',
  talk: '<path d="M4 5h16v11h-9.500L6 20v-4H4z"/>',
  hide: '<path d="M3 12s3.500-6 9-6 9 6 9 6-3.500 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.600"/><path d="M4 4l16 16"/>'
};
const MENU = [['daily', 'Daily check-in'], ['dance', 'Dance'], ['play', 'Play'], ['pet', 'Pet'], ['hug', 'Hug'], ['feed', 'Feed'], ['sleep', 'Sleep'], ['talk', 'Talk'], ['hide', 'Hide']];

const root = document.createElement('aside');
root.id = 'shy-companion'; root.className = 'edge-r'; root.dataset.mood = 'idle';
root.setAttribute('aria-label', 'Floating companion');
root.innerHTML =
  '<div class="sc-stage"><div class="sc-shadow"></div>' +
  '<div class="sc-pod-wrap"><button type="button" class="sc-pod pod-closed" aria-label="Wake her up">' + POD_SVG + '<span class="sc-zzz" aria-hidden="true"><i>z</i><i>z</i><i>Z</i></span></button></div>' +
  '<div class="sc-float"><div class="sc-travel"><div class="sc-actor"><button type="button" class="sc-character" aria-label="Companion — tap for actions, drag to move">' + Art.svg() + '</button></div></div></div>' +
  '<div class="sc-fx" aria-hidden="true"></div></div>' +
  '<div class="sc-bubble" role="status" aria-live="polite"></div>' +
  '<div class="sc-menu" role="menu" aria-label="Companion actions"><div class="sc-menu-title">Companion</div>' +
  MENU.map(([id, label]) => '<button type="button" role="menuitem" data-action="' + id + '"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ICON[id] + '</svg>' + label + '</button>').join('') + '</div>' +
  '<button type="button" class="sc-peek" aria-label="Bring her back">' + BOW_SVG + '</button>';
document.body.appendChild(root);

const $ = s => root.querySelector(s);
const stage = $('.sc-stage'), podWrap = $('.sc-pod-wrap'), pod = $('.sc-pod'), travel = $('.sc-travel'), actor = $('.sc-actor');
const character = $('.sc-character'), art = $('.sc-art'), fx = $('.sc-fx'), bubble = $('.sc-bubble'), menu = $('.sc-menu'), peek = $('.sc-peek');
const earL = $('.sc-ear-l'), earR = $('.sc-ear-r');

/* ------------------------------------------------------------------- state */
let busy = null, dragging = false, menuOpen = false, covered = false, mood = 'idle', animName = '';
let moodT = 0, bubbleT = 0, menuT = 0, randomT = 0, lastTapAt = 0, lastAct = Date.now(), hiddenAt = 0, suppressClick = 0, destroyed = false;
const pos = { x: 0, y: 0, edge: data.pos?.edge || 'r', yr: data.pos?.yr ?? 0.78 };
const seq = new Set();                 // timers belonging to a running sequence
const micro = {}; let microOn = false;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
function later(fn, ms) { const id = setTimeout(() => { seq.delete(id); if (!destroyed) fn(); }, ms); seq.add(id); return id; }
function cancelSeq() { seq.forEach(clearTimeout); seq.clear(); }

/* ---------------------------------------------------------------- geometry */
const probe = document.createElement('div');
probe.setAttribute('aria-hidden', 'true');
probe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
document.body.appendChild(probe);
function safeInsets() {
  const c = getComputedStyle(probe);
  return { t: parseFloat(c.paddingTop) || 0, r: parseFloat(c.paddingRight) || 0, b: parseFloat(c.paddingBottom) || 0, l: parseFloat(c.paddingLeft) || 0 };
}
const NAV_H = 12, STATUS_H = 34, PAD = 6;
function bounds() {
  const dev = document.querySelector('.device'), dr = dev?.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const R = dr && dr.width > 0 ? dr : { left: 0, top: 0, right: vw, bottom: vh };
  const devL = Math.max(0, R.left), devR = Math.min(vw, R.right), devT = Math.max(0, R.top), devB = Math.min(vh, R.bottom);
  const S = root.offsetWidth || 90, sf = safeInsets();
  const minX = devL + PAD + sf.l, maxX = Math.max(minX, devR - PAD - sf.r - S);
  const minY = devT + sf.t + STATUS_H, maxY = Math.max(minY, devB - sf.b - NAV_H - PAD - S);
  return { S, devL, devR, devT, devB, minX, maxX, minY, maxY, sf };
}
function apply(x, y) {
  pos.x = Math.round(x); pos.y = Math.round(y);
  root.style.transform = 'translate3d(' + pos.x + 'px,' + pos.y + 'px,0)';
}
function updateSides(b = bounds()) {
  root.classList.toggle('edge-l', pos.edge === 'l'); root.classList.toggle('edge-r', pos.edge === 'r');
  root.classList.toggle('v-top', pos.y - b.minY < 84);
  root.classList.toggle('menu-below', pos.y - b.minY < 150 && pos.y + b.S + 150 < b.devB - b.sf.b - NAV_H);
}
function placeFromStored(animate) {
  const b = bounds();
  if (animate) { root.classList.add('is-settling'); setTimeout(() => root.classList.remove('is-settling'), 650); }
  apply(pos.edge === 'l' ? b.minX : b.maxX, b.minY + pos.yr * (b.maxY - b.minY));
  updateSides(b);
}
let reflowRaf = 0;
function reflow() { if (reflowRaf) return; reflowRaf = requestAnimationFrame(() => { reflowRaf = 0; if (!dragging && !destroyed) placeFromStored(false); }); }
function settle(vx = 0) {
  const b = bounds(), mid = (b.devL + b.devR) / 2, center = pos.x + b.S / 2;
  pos.edge = Math.abs(vx) > 0.55 ? (vx < 0 ? 'l' : 'r') : (center < mid ? 'l' : 'r');
  const y = clamp(pos.y, b.minY, b.maxY);
  pos.yr = b.maxY > b.minY ? (y - b.minY) / (b.maxY - b.minY) : 0.5;
  data.pos = { edge: pos.edge, yr: +pos.yr.toFixed(4) };
  placeFromStored(true); save();
}
function resetPosition() { pos.edge = 'r'; pos.yr = 0.78; data.pos = null; closeMenu(); placeFromStored(true); save(); }

/* ------------------------------------------------- expression / look / anim */
const setExpr = e => { art.dataset.expr = e; };
const look = (x, y) => { art.style.setProperty('--lx', x); art.style.setProperty('--ly', y); };
function setMood(m, ms) {
  clearTimeout(moodT); mood = m; root.dataset.mood = m; setExpr(m);
  if (m === 'bored') { look(-3.5, 1.5); later(() => { if (mood === 'bored') look(3.5, -1); }, 1500); } else look(0, 0);
  if (ms > 0) moodT = setTimeout(() => { if (!busy) setMood('idle'); }, ms);
}
const LOOPING = new Set(['a-dance', 'a-sway', 'a-chew']);
function playAnim(name) {
  if (!name) return;
  if (animName) actor.classList.remove(animName);
  void actor.offsetWidth;
  animName = name; actor.classList.add(name);
}
function stopAnim() { if (animName) actor.classList.remove(animName); animName = ''; }
actor.addEventListener('animationend', e => { if (e.target === actor && animName && !LOOPING.has(animName)) { actor.classList.remove(animName); animName = ''; } });
const GLYPH = { heart: '♥', star: '✦', note: '♪', anger: '!', sweat: '✧', zzz: 'z' };
const PARTICLE_SVG = {
  food: '<svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M12 22c-4.500-2-7-6.500-6.800-10 .1-2.300 2.600-3.400 6.800-3.400s6.700 1.100 6.800 3.400c.2 3.500-2.300 8-6.800 10z" fill="#f0627f" stroke="#6b463f" stroke-width="1.600"/><path d="M7.500 9 12 5.500 16.500 9z" fill="#7fc47a" stroke="#6b463f" stroke-width="1.400" stroke-linejoin="round"/><g fill="#ffe3a1"><circle cx="9.500" cy="13" r=".8"/><circle cx="14.500" cy="13" r=".8"/><circle cx="12" cy="16.500" r=".8"/></g></svg>',
  hand: '<svg viewBox="0 0 24 24" width="100%" height="100%"><g fill="#ffdce2" stroke="#6b463f" stroke-width="1.500"><ellipse cx="12" cy="15" rx="6" ry="5"/><circle cx="5.500" cy="9.500" r="2.200"/><circle cx="9.500" cy="5.500" r="2.200"/><circle cx="14.500" cy="5.500" r="2.200"/><circle cx="18.500" cy="9.500" r="2.200"/></g></svg>'
};
function emit(kind) {
  if (!animating || fx.childElementCount > 14) return;
  const p = document.createElement('span');
  p.className = 'sc-p p-' + kind; if (PARTICLE_SVG[kind]) p.innerHTML = PARTICLE_SVG[kind]; else p.textContent = GLYPH[kind] || '✦';
  p.style.setProperty('--dx', rand(-30, 30).toFixed(0) + 'px'); p.style.setProperty('--rot', rand(-24, 24).toFixed(0) + 'deg'); p.style.setProperty('--dur', rand(1.2, 1.9).toFixed(2) + 's');
  p.addEventListener('animationend', () => p.remove(), { once: true });
  setTimeout(() => p.remove(), 2600);
  fx.appendChild(p);
}
function react(r) {
  if (!r || busy) return;
  if (r.mood) setMood(r.mood, r.ms);
  if (r.anim) playAnim(r.anim);
  (r.fx || []).forEach((k, i) => setTimeout(() => emit(k), i * 150));
  if (r.yawn) { setExpr('yawn'); setTimeout(() => { if (mood === 'sleepy' && !busy) setExpr('sleepy'); }, 1700); }
  if (r.say) say(r.say);
}

/* ------------------------------------------------------------ speech bubble */
function say(text, ms, force) {
  if (!text || data.opts.enabled === false || root.classList.contains('is-peeking')) return;
  if (!force && !data.opts.bubbles) return;
  const userName = String(rumiHomeProfile.userName || '').trim();
  if (rumiHomeProfile.useUserName !== false && userName && Math.random() < (0.08 + Math.min(5, Number(rumiHomeProfile.intensity) || 3) * 0.035) && !String(text).toLowerCase().includes(userName.toLowerCase())) text = 'Hey ' + userName + ', ' + text.charAt(0).toLowerCase() + text.slice(1);
  bubble.textContent = text; bubble.classList.add('show'); brain.noteBubble();
  clearTimeout(bubbleT); bubbleT = setTimeout(hideBubble, ms || Math.min(5200, 1800 + text.length * 55));
}
function hideBubble() { clearTimeout(bubbleT); bubble.classList.remove('show'); }

/* -------------------------------------------------------------------- menu */
function openMenu() {
  if (busy || data.sleeping) return;
  updateSides(); hideBubble(); menuOpen = true; root.classList.add('menu-open');
  clearTimeout(menuT); menuT = setTimeout(closeMenu, 9000);
}
function closeMenu() { clearTimeout(menuT); if (!menuOpen) return; menuOpen = false; root.classList.remove('menu-open'); }
menu.addEventListener('click', e => {
  const b = e.target.closest('[data-action]'); if (!b) return;
  closeMenu(); runAction(b.dataset.action);
});
menu.addEventListener('pointerdown', e => e.stopPropagation());

/* ----------------------------------------------------------------- actions */
function releaseAct() { busy = null; root.classList.remove('is-busy'); syncSettings(); }
function beginAct() { busy = 'act'; root.classList.add('is-busy'); cancelSeq(); syncSettings(); }
function endAct(delay, finalMood = 'idle', finalMs = 0) {
  later(() => {
    stopAnim(); art.classList.remove('pose-hug', 'pose-up', 'is-talking'); fx.querySelectorAll('.sc-toy').forEach(n => n.remove());
    releaseAct(); setMood(finalMood, finalMs);
  }, delay);
}
function runAction(a) {
  if (busy || data.sleeping) return;
  if (a === 'daily') { window.dispatchEvent(new CustomEvent('rumi:open-daily')); return; }
  const fn = { dance: doDance, play: doPlay, pet: doPet, hug: doHug, feed: doFeed, sleep: startSleep, talk: doTalk, hide: doHide }[a];
  if (fn) fn();
}
function doDance() {
  const r = brain.interact('dance'); beginAct(); hideBubble();
  setMood('happy'); playAnim('a-dance'); say(r.say, 2600, true);
  for (let i = 0; i < 8; i++) later(() => emit(i % 3 === 0 ? 'star' : 'note'), 300 + i * 480);
  endAct(4400, 'happy', 1600);
}
function doPlay() {
  const r = brain.interact('play'); beginAct(); hideBubble();
  const side = pos.edge === 'l' ? 1 : -1;
  const toss = () => { const t = document.createElement('span'); t.className = 'sc-toy'; t.style.setProperty('--side', side); t.addEventListener('animationend', () => t.remove(), { once: true }); fx.appendChild(t); };
  setMood('mischievous'); toss(); look(side * 3.5, -1);
  later(() => { look(0, 2); playAnim('a-pounce'); emit('star'); }, 900);
  later(() => { say(r.say, 1600, true); setExpr('happy'); toss(); look(side * 3.5, -1); }, 1700);
  later(() => { look(0, 2); playAnim('a-pounce'); emit('star'); emit('heart'); }, 2600);
  endAct(3500, 'happy', 1600);
}
function doPet() {
  const r = brain.interact('pet'); beginAct(); hideBubble();
  setMood('love'); emit('hand');
  later(() => { playAnim('a-squish'); emit('heart'); }, 450);
  later(() => { playAnim('a-squish'); emit('heart'); say(r.say, 2200, true); }, 1050);
  later(() => emit('heart'), 1500);
  endAct(2300, 'love', 2000);
}
function doHug() {
  const r = brain.interact('hug'); beginAct(); hideBubble();
  setMood('love'); art.classList.add('pose-hug');
  later(() => { playAnim('a-squish'); emit('heart'); }, 350);
  later(() => { emit('heart'); say(r.say, 2400, true); playAnim('a-squish'); }, 1100);
  later(() => emit('heart'), 1800);
  endAct(2700, 'love', 2200);
}
function doFeed() {
  const r = brain.interact('feed'); beginAct(); hideBubble();
  setMood('surprised'); emit('food');
  later(() => { setExpr('eating'); playAnim('a-chew'); }, 800);
  later(() => { stopAnim(); setExpr('happy'); emit('heart'); say(r.say, 2200, true); playAnim('a-hop2'); }, 2500);
  endAct(3600, 'happy', 1800);
}
function doTalk() {
  const r = brain.interact('talk'); beginAct();
  setMood(r.mood, 0); playAnim('a-nod'); art.classList.add('is-talking');
  say(r.say, undefined, true);
  later(() => art.classList.remove('is-talking'), Math.min(2400, 600 + r.say.length * 55));
  endAct(2600, r.mood, 2200);
}
function doHide() {
  beginAct(); say(brain.line('hide'), 1000, true); setMood('mischievous');
  later(() => { releaseAct(); setPeeking(true); }, 1000);
}
function setPeeking(on) {
  data.peeking = on; root.classList.toggle('is-peeking', on);
  closeMenu(); hideBubble(); syncRunning(); syncSettings(); save();
}
function unpeek(withReaction = true) {
  if (!data.peeking) return;
  setPeeking(false);
  if (withReaction) { setMood('surprised', 1000); playAnim('a-jump'); later(() => { setMood('happy', 2200); say(brain.line('peek'), 1800); emit('star'); }, 900); }
}
peek.addEventListener('click', () => unpeek(true));
peek.addEventListener('pointerdown', e => e.stopPropagation());

/* -------------------------------------------------------------- sleeping pod */
const setPod = (x, y) => { podWrap.style.setProperty('--pod-x', x + 'px'); podWrap.style.setProperty('--pod-y', y + 'px'); };
const openPod = on => { pod.classList.toggle('pod-open', on); pod.classList.toggle('pod-closed', !on); };
pod.addEventListener('animationend', e => { if (e.target === pod) pod.classList.remove('pod-in', 'pod-shake', 'pod-snap'); });
function playPod(cls) { pod.classList.remove('pod-in', 'pod-out', 'pod-shake', 'pod-snap'); void pod.offsetWidth; pod.classList.add(cls); }
function travelVars(tx, ty, ts, tr) {
  travel.style.setProperty('--tx', tx + 'px'); travel.style.setProperty('--ty', ty + 'px');
  travel.style.setProperty('--ts', ts); travel.style.setProperty('--tr', tr + 'deg');
}
function resetTravel() {
  travel.classList.remove('is-travelling', 'is-entering', 'is-popping'); travel.style.opacity = '';
  travelVars(0, 0, 1, 0);
}
function showSleepingPod() {          // static, e.g. after reload
  podWrap.classList.add('is-instant'); setPod(0, 0); openPod(false);
  root.classList.add('has-pod', 'is-sleeping', 'zzz-on');
  art.classList.add('is-curled'); setMood('sleeping'); resetTravel();
  requestAnimationFrame(() => podWrap.classList.remove('is-instant'));
}
function startSleep() {
  if (data.sleeping || busy || data.opts.enabled === false) return;
  if (data.peeking) setPeeking(false);
  cancelSeq(); closeMenu(); hideBubble(); stopAnim();
  busy = 'sleep'; root.classList.add('is-busy'); syncSettings();
  const S = root.offsetWidth || 90, dir = pos.edge === 'l' ? 1 : -1, px = dir * S * 1.05;
  const dx = px, dy = S * 0.12;                         // pod centre relative to hers
  setMood('sleepy'); say(brain.line('sleepy'), 1700, true);
  podWrap.classList.add('is-instant'); setPod(px, 0); openPod(false); root.classList.add('has-pod'); void podWrap.offsetWidth; podWrap.classList.remove('is-instant');
  playPod('pod-in');
  later(() => { setExpr('yawn'); playAnim('a-stretch'); look(dir * 3, 0); }, 800);
  later(() => { setExpr('sleepy'); openPod(true); }, 2000);
  later(() => { travel.classList.add('is-travelling'); travelVars(dx, dy - S * 0.1, 0.62, dir * 8); }, 2650);
  later(() => { art.classList.add('is-curled'); setMood('sleepy'); }, 3550);
  later(() => { travel.classList.remove('is-travelling'); travel.classList.add('is-entering'); travelVars(dx, dy + S * 0.06, 0.1, dir * 30); travel.style.opacity = '0'; }, 3900);
  later(() => { openPod(false); }, 4700);
  later(() => { playPod('pod-snap'); data.sleeping = true; data.sleepAt = Date.now(); root.classList.add('is-sleeping', 'zzz-on'); setMood('sleeping'); resetTravel(); look(0, 0); save(); syncSettings(); }, 5350);
  later(() => { setPod(0, 0); }, 5500);
  later(() => { releaseAct(); syncRunning(); }, 6500);
}
function startWake(source = 'tap') {
  if (!data.sleeping || busy) return;
  cancelSeq(); busy = 'wake'; root.classList.add('is-busy'); syncSettings();
  const early = Date.now() - data.sleepAt < 90000;
  const tapped = source === 'tap';
  if (tapped) { playPod('pod-shake'); say(brain.line('pod'), 1100, true); }
  const t0 = tapped ? 750 : 150;
  later(() => { openPod(true); root.classList.remove('zzz-on'); }, t0);
  later(() => {
    data.sleeping = false; save(); syncSettings();
    root.classList.remove('is-sleeping'); setMood('sleepy');
    const S = root.offsetWidth || 90;
    resetTravel(); travelVars(0, S * 0.12, 0.12, 20); travel.style.opacity = '0'; void travel.offsetWidth;
    travel.classList.add('is-popping'); travelVars(0, 0, 1, 0); travel.style.opacity = '1';
    syncRunning();
  }, t0 + 550);
  later(() => { art.classList.remove('is-curled'); setExpr('yawn'); art.classList.add('pose-stretch'); playAnim('a-stretch'); }, t0 + 1250);
  later(() => {
    art.classList.remove('pose-stretch'); resetTravel(); releaseAct();
    const r = brain.interact('wake', { early }); setMood('idle'); react(r); openPod(false);
  }, t0 + 2750);
  later(() => playPod('pod-out'), t0 + 3500);
  later(() => { root.classList.remove('has-pod'); pod.classList.remove('pod-out'); setPod(0, 0); }, t0 + 4100);
}
function podTap() {
  if (busy || !data.sleeping) return;
  startWake('tap');
}

/* ------------------------------------------------------- pointer: drag/tap */
function bindPointer(el, { onTap, onLong, canDrag }) {
  let st = null;
  el.addEventListener('pointerdown', e => {
    if (st || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.stopPropagation();
    st = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y, moved: false, long: false, lastX: e.clientX, lastT: performance.now(), vx: 0, b: null, timer: 0 };
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    if (onLong) st.timer = setTimeout(() => { if (st && !st.moved) { st.long = true; haptic(); onLong(); } }, 520);
  });
  el.addEventListener('pointermove', e => {
    if (!st || e.pointerId !== st.id) return;
    const dx = e.clientX - st.sx, dy = e.clientY - st.sy;
    if (!st.moved) {
      if (Math.hypot(dx, dy) < 10 || (canDrag && !canDrag())) return;
      st.moved = true; clearTimeout(st.timer); st.b = bounds(); beginDrag();
    }
    e.preventDefault();
    const now = performance.now(), dt = Math.max(1, now - st.lastT);
    st.vx = st.vx * 0.6 + ((e.clientX - st.lastX) / dt) * 0.4; st.lastX = e.clientX; st.lastT = now;
    const b = st.b;
    apply(clamp(st.ox + dx, b.devL + PAD, b.devR - PAD - b.S), clamp(st.oy + dy, b.devT + b.sf.t + PAD, b.devB - b.sf.b - PAD - b.S));
    actor.style.setProperty('--tilt', clamp(st.vx * 22, -16, 16).toFixed(1) + 'deg');
  });
  const finish = (e, cancelled) => {
    if (!st || e.pointerId !== st.id) return;
    clearTimeout(st.timer);
    const s = st; st = null;
    try { el.releasePointerCapture(e.pointerId); } catch (_) {}
    if (s.moved) { suppressClick = Date.now() + 350; endDrag(s.vx); }
    else if (!cancelled && !s.long) { suppressClick = Date.now() + 350; onTap && onTap(); }
    else if (s.long) suppressClick = Date.now() + 350;
  };
  el.addEventListener('pointerup', e => finish(e, false));
  el.addEventListener('pointercancel', e => finish(e, true));
  el.addEventListener('lostpointercapture', e => finish(e, true));
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('dragstart', e => e.preventDefault());
}
function haptic() { try { tg?.HapticFeedback?.impactOccurred?.('light'); } catch (_) {} try { navigator.vibrate?.(12); } catch (_) {} }
function beginDrag() {
  dragging = true; closeMenu(); hideBubble(); root.classList.add('is-dragging'); root.classList.remove('is-settling');
  if (!data.sleeping && !busy) { setMood('surprised'); const r = brain.interact('lift'); if (r.say) say(r.say, 1400); }
}
function endDrag(vx) {
  dragging = false; root.classList.remove('is-dragging'); actor.style.setProperty('--tilt', '0deg');
  settle(vx);
  if (!data.sleeping && !busy) { setTimeout(() => { if (!busy && !dragging) { setMood('idle'); react(brain.interact('drop')); } }, 520); }
}
function charTap() {
  if (busy || data.sleeping) return;
  const now = Date.now();
  if (now - lastTapAt < 340) { lastTapAt = 0; closeMenu(); react(brain.interact('doubleTap')); return; }
  lastTapAt = now;
  if (menuOpen) { closeMenu(); return; }
  const r = brain.interact('tap'); react(r);
  if (!r.tantrum) openMenu();
}
function charLong() { if (busy || data.sleeping) return; react(brain.interact('longPress')); openMenu(); }
bindPointer(character, { onTap: charTap, onLong: charLong, canDrag: () => !busy });
bindPointer(pod, { onTap: podTap, canDrag: () => !busy });
// Keyboard activation (Enter / Space) arrives as a click with detail 0.
character.addEventListener('click', e => { if (e.detail === 0) charTap(); });
pod.addEventListener('click', e => { if (e.detail === 0) podTap(); });
// Never let a drag-release leak a click into the launcher underneath.
root.addEventListener('click', e => { if (suppressClick > Date.now() && e.detail !== 0 && e.target.closest('.sc-character,.sc-pod')) { e.stopPropagation(); e.preventDefault(); } }, true);
// Keep her gestures from reaching the launcher's swipe handling.
['touchstart', 'touchmove'].forEach(t => root.addEventListener(t, e => e.stopPropagation(), { passive: true }));

/* ----------------------------------------------------- idle micro-behaviour */
let animating = false;
const eyeOpenExpr = new Set(['idle', 'bored', 'mischievous']);
function blink() {
  if (!eyeOpenExpr.has(art.dataset.expr) || data.sleeping) return;
  art.classList.add('is-blink'); setTimeout(() => art.classList.remove('is-blink'), 130);
  if (Math.random() < 0.18) setTimeout(blink, 280);
}
function wander() {
  if (busy || dragging || !['idle', 'bored', 'mischievous', 'sleepy', 'sassy'].includes(art.dataset.expr)) return;
  if (Math.random() < 0.35) look(0, 0); else look(+rand(-3.6, 3.6).toFixed(1), +rand(-2.2, 2.6).toFixed(1));
}
function twitch() { const e = Math.random() < 0.5 ? earL : earR; e.classList.add('twitch'); setTimeout(() => e.classList.remove('twitch'), 500); }
const calm = () => !busy && !dragging && !menuOpen && mood === 'idle' && !data.sleeping && !animName;
function loop(name, min, max, fn) {
  const arm = () => { micro[name] = setTimeout(() => { if (microOn && !destroyed) { try { fn(); } catch (_) {} } arm(); }, rand(min, max)); };
  arm();
}
function startMicro() {
  if (microOn) return; microOn = true;
  loop('blink', 2200, 5800, blink); loop('look', 2600, 6500, wander); loop('ear', 6500, 15000, twitch);
  loop('tilt', 9000, 19000, () => { if (calm()) playAnim(Math.random() < 0.5 ? 'a-tilt-l' : 'a-tilt-r'); });
  loop('hop', 16000, 34000, () => { if (calm()) playAnim('a-hop'); });
  armRandom();
}
function stopMicro() { microOn = false; Object.keys(micro).forEach(k => { clearTimeout(micro[k]); delete micro[k]; }); clearTimeout(randomT); }
const safeToAct = () => animating && microOn && !busy && !dragging && !menuOpen && !data.sleeping && !data.peeking && !covered && !document.body.classList.contains('keyboard-open');
function armRandom() {
  clearTimeout(randomT);
  if (!microOn || !data.opts.random) return;
  randomT = setTimeout(() => {
    if (safeToAct()) {
      const c = brain.randomTick({ inactiveMs: Date.now() - lastAct });
      if (c) { if (c.say && !data.opts.bubbles) c.say = null; react(c); }
    }
    armRandom();
  }, brain.nextDelay());
}
function syncRunning() {
  animating = data.opts.enabled && !document.hidden && !covered;
  root.classList.toggle('is-paused', !animating);
  const wantMicro = animating && !data.sleeping && !data.peeking;
  if (wantMicro) startMicro(); else stopMicro();
}

/* ------------------------------------------------ notifications / presence */
function focusOn() { try { return !!JSON.parse(localStorage.getItem('shytphone:simulated-quick-settings:v1:' + (uid || 'guest')) || '{}').focus; } catch (_) { return false; } }
// Only the *fact* that something arrived is used; title/body are never read.
function onNotification() {
  if (!data.opts.enabled || data.peeking || !animating) return;
  const r = brain.onNotification();
  if (data.sleeping) { if (!busy) playPod('pod-snap'); return; }
  if (busy || dragging) return;
  look(2.8, -3.6); setTimeout(() => look(0, 0), 2300);
  if (r.mood) setMood(r.mood, 1900);
  playAnim(r.anim);
  if (r.say && !focusOn()) say(r.say, 2200);
}
function onActivity() {
  const now = Date.now(), away = now - lastAct; lastAct = now;
  if (away > 5 * 60000 && safeToAct()) react(brain.interact('returned'));
}
function syncNativeRumi() {
  try {
    window.SheeshPlatform?.rumiOverlay?.syncState?.({
      mood: mood || 'idle',
      sleeping: !!data.sleeping,
      xFraction: pos.edge === 'l' ? 0 : 1,
      yFraction: Number(pos.yr) || 0.42
    });
  } catch (_) {}
}
function onVisibility() {
  if (document.hidden) { hiddenAt = Date.now(); persist(); syncNativeRumi(); syncRunning(); return; }
  const away = Date.now() - hiddenAt; syncRunning();
  if (hiddenAt && away > 5 * 60000 && safeToAct()) setTimeout(() => react(brain.interact('returned')), 600);
  hiddenAt = 0;
}
function onOutsidePointer(e) {
  onActivity();
  if (menuOpen && !root.contains(e.target)) closeMenu();
}
const onKey = e => { if (e.key === 'Escape') closeMenu(); };
const onNotifEvt = () => onNotification();
let inAppMusicPlaying = false, lastInAppTrack = '';
const onMediaEvt = e => {
  const d = e?.detail || {};
  const playing = !!d.playing;
  const trackSig = (d.title || '') + '|' + (d.artist || '');
  if (!data.opts.enabled || data.sleeping || data.peeking || !animating) return;
  if (playing && !inAppMusicPlaying) {
    inAppMusicPlaying = true;
    lastInAppTrack = trackSig;
    if (!busy && !dragging && !menuOpen) {
      setMood('happy');
      playAnim('a-dance');
      emit('note');
      if (d.title && data.opts.bubbles) say('Ooh, ' + String(d.title).slice(0, 28) + ' ♪', 2400);
    }
  } else if (playing && trackSig && trackSig !== lastInAppTrack) {
    lastInAppTrack = trackSig;
    if (!busy && !dragging) { emit('note'); emit('star'); }
  } else if (!playing && inAppMusicPlaying) {
    inAppMusicPlaying = false;
    if (!busy && animName === 'a-dance') { stopAnim(); setMood('idle'); }
  }
};
const isEditableEl = el => !!(el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['range', 'checkbox', 'radio', 'button', 'submit', 'file'].includes(el.type)) || el.isContentEditable));
const onFocusIn = e => {
  if (!isEditableEl(e.target)) return;
  try { window.SheeshPlatform?.rumiOverlay?.reportInAppTyping?.(true); } catch (_) {}
  if (safeToAct()) { look(0, 2.5); setMood('mischievous', 2200); }
};
const onFocusOut = () => {
  try { window.SheeshPlatform?.rumiOverlay?.reportInAppTyping?.(false); } catch (_) {}
  if (!busy) look(0, 0);
};
document.addEventListener('pointerdown', onOutsidePointer, { capture: true, passive: true });
document.addEventListener('keydown', onKey);
document.addEventListener('visibilitychange', onVisibility);
document.addEventListener('focusin', onFocusIn, true);
document.addEventListener('focusout', onFocusOut, true);
window.addEventListener('shytphone:notification-added', onNotifEvt);
window.addEventListener('shytphone:media', onMediaEvt);
window.addEventListener('resize', reflow);
window.addEventListener('orientationchange', reflow);
window.addEventListener('pagehide', persist);
const shade = document.getElementById('simShade');
const shadeObs = shade ? new MutationObserver(() => { covered = shade.classList.contains('open'); root.classList.toggle('is-covered', covered); if (covered) closeMenu(); syncRunning(); }) : null;
shadeObs?.observe(shade, { attributes: true, attributeFilter: ['class'] });

/* ----------------------------------------------------------------- settings */
const sel = id => document.getElementById(id);
const ui = { enabled: sel('scEnabled'), random: sel('scRandom'), bubbles: sel('scBubbles'), reset: sel('scReset'), sleep: sel('scSleep'), wake: sel('scWake'), status: sel('scStatus'), freq: Array.from(document.querySelectorAll('[data-sc-freq]')) };
function setToggle(b, on) { if (!b) return; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); }
function syncSettings() {
  const o = data.opts;
  setToggle(ui.enabled, o.enabled); setToggle(ui.random, o.random); setToggle(ui.bubbles, o.bubbles);
  ui.freq.forEach(b => { const on = b.dataset.scFreq === o.frequency; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); b.disabled = !o.enabled; });
  if (ui.random) ui.random.disabled = !o.enabled; if (ui.bubbles) ui.bubbles.disabled = !o.enabled;
  if (ui.reset) ui.reset.disabled = !o.enabled;
  if (ui.sleep) ui.sleep.disabled = !o.enabled || data.sleeping || !!busy;
  if (ui.wake) ui.wake.disabled = !o.enabled || !data.sleeping || !!busy;
  if (ui.status) ui.status.textContent = !o.enabled ? 'Companion is switched off.' : data.sleeping ? 'Asleep in her capsule — tap it to wake her.' : data.peeking ? 'Hiding at the edge of the screen.' : 'Awake and floating around.';
}
function setOption(k, v) {
  if (!(k in data.opts) || typeof v !== typeof data.opts[k]) return;
  data.opts[k] = v;
  if (k === 'frequency') { if (!['calm', 'normal', 'chatty'].includes(v)) { data.opts[k] = 'normal'; } brain.setFrequency(data.opts[k]); armRandom(); }
  if (k === 'enabled') applyEnabled();
  if (k === 'bubbles' && !v) hideBubble();
  if (k === 'random') armRandom();
  persist(); syncSettings();
}
function applyEnabled() {
  const on = data.opts.enabled;
  root.classList.toggle('is-disabled', !on);
  if (!on) { cancelSeq(); closeMenu(); hideBubble(); stopAnim(); if (busy) { releaseAct(); } if (data.sleeping) { /* stays asleep */ } resolveInterrupted(); }
  syncRunning();
  if (on) { placeFromStored(false); setTimeout(() => { if (data.opts.enabled && !data.sleeping && !data.peeking) { setMood('happy', 2200); say(brain.line('greet'), 2200); } }, 500); }
}
// If the companion is switched off mid-sequence, land in a consistent state.
function resolveInterrupted() {
  art.classList.remove('pose-hug', 'pose-up', 'pose-stretch', 'is-talking'); resetTravel(); fx.replaceChildren();
  if (data.sleeping) { showSleepingPod(); } else { root.classList.remove('has-pod', 'is-sleeping', 'zzz-on'); art.classList.remove('is-curled'); openPod(false); setMood('idle'); }
}
ui.enabled?.addEventListener('click', () => setOption('enabled', !data.opts.enabled));
ui.random?.addEventListener('click', () => setOption('random', !data.opts.random));
ui.bubbles?.addEventListener('click', () => setOption('bubbles', !data.opts.bubbles));
ui.freq.forEach(b => b.addEventListener('click', () => setOption('frequency', b.dataset.scFreq)));
ui.reset?.addEventListener('click', () => { resetPosition(); if (!data.sleeping) { setMood('happy', 1800); say('Back to my spot!', 1800); } });
ui.sleep?.addEventListener('click', startSleep);
ui.wake?.addEventListener('click', () => startWake('settings'));

/* --------------------------------------------------------------------- init */
function init() {
  root.classList.toggle('is-disabled', !data.opts.enabled);
  placeFromStored(false);
  if (data.sleeping) showSleepingPod();
  if (data.peeking) root.classList.add('is-peeking');
  syncSettings(); syncRunning();
  const greet = () => {
    if (destroyed || !data.opts.enabled || data.sleeping || data.peeking || busy) return;
    const away = data.lastSeen ? Date.now() - data.lastSeen : Infinity;
    if (away > 30 * 60000 && data.lastSeen) react(brain.interact('returned'));
    else if (away > 3 * 60000) { setMood('happy', 2400); playAnim('a-hop'); say(brain.line('greet'), 2200); }
  };
  if (document.body.classList.contains('access-ready')) setTimeout(greet, 900);
  else { const mo = new MutationObserver(() => { if (document.body.classList.contains('access-ready')) { mo.disconnect(); setTimeout(greet, 900); placeFromStored(false); } }); mo.observe(document.body, { attributes: true, attributeFilter: ['class'] }); }
}
init();

function destroy() {
  destroyed = true; cancelSeq(); stopMicro(); persist();
  [moodT, bubbleT, menuT, randomT].forEach(clearTimeout);
  document.removeEventListener('pointerdown', onOutsidePointer, true); document.removeEventListener('keydown', onKey);
  document.removeEventListener('visibilitychange', onVisibility); window.removeEventListener('shytphone:notification-added', onNotifEvt);
  document.removeEventListener('focusin', onFocusIn, true); document.removeEventListener('focusout', onFocusOut, true);
  window.removeEventListener('shytphone:media', onMediaEvt);
  window.removeEventListener('resize', reflow); window.removeEventListener('orientationchange', reflow); window.removeEventListener('pagehide', persist);
  shadeObs?.disconnect(); root.remove(); probe.remove(); window.__shyCompanionLoaded = false; delete window.ShytphoneCompanion;
}

window.ShytphoneCompanion = {
  configureProfile(profile) {
    if (!profile || typeof profile !== 'object') return;
    rumiHomeProfile = { ...rumiHomeProfile, ...profile };
    rumiHomeProfile.rumiName = String(rumiHomeProfile.rumiName || 'Rumi').slice(0, 24);
    rumiHomeProfile.userName = String(rumiHomeProfile.userName || '').slice(0, 32);
    brain.setPersonalities?.(rumiHomeProfile.personalities);
    root.setAttribute('aria-label', rumiHomeProfile.rumiName + ' floating companion');
  },
  setWardrobeOverlay(markup) {
    const old = root.querySelector('.sc-wardrobe-overlay');
    old?.remove();
    if (!markup) return;
    const holder = document.createElement('div');
    holder.innerHTML = String(markup);
    const svg = holder.querySelector('svg');
    if (!svg) return;
    svg.classList.add('sc-wardrobe-overlay');
    svg.setAttribute('aria-hidden', 'true');
    character.appendChild(svg);
  },
  show() { setOption('enabled', true); },
  hide() { setOption('enabled', false); },       // switch the companion off (same as Settings)
  peek() { if (!busy && !data.sleeping) doHide(); },
  sleep: startSleep, wake: () => startWake('api'),
  say: (t, ms) => say(String(t || ''), ms, true), reactToDailyEvent(m, text) { if (!busy && !data.sleeping && data.opts.enabled) { setMood(m || 'happy', 2600); say(String(text||''),2600,true); } }, setMood: (m, ms) => { if (Brain.MOODS.includes(m) || m === 'yawn' || m === 'eating') { setMood(m, ms || 0); } },
  resetPosition, setOption, destroy,
  getState: () => ({ ...data, opts: { ...data.opts }, mood, busy, position: { ...pos } }),
  expressions: Art.EXPRESSIONS.slice(), element: root
};
})();
