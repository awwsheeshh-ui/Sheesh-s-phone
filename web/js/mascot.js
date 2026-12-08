/* Mascot selection for Rumi's Home.
 *
 * One source of truth (`SheeshMascot.active()`), persisted in the browser and mirrored to the native
 * Android overlay through RumiOverlay.setMascot(). Native storage is authoritative on startup, so the
 * floating window and every in-app Rumi surface always agree. Only ONE mascot is ever rendered on a
 * page element: painting a jelly companion destroys the previous controller on that element and
 * switching away releases every live jelly animation loop.
 *
 * Also owns the "Choose your companion" switcher and BLUE's design studio (expression library,
 * animation presets, props/poses, bubble + icon style, behaviour notes). */
(() => {
  'use strict';
  if (window.SheeshMascot) return;

  const KEY = 'sheesh-active-mascot-v1';
  const IDS = ['rumi', 'blue', 'grey'];
  const norm = v => { const s = String(v == null ? '' : v).trim().toLowerCase(); return IDS.includes(s) ? s : 'rumi'; };
  const isJelly = id => id === 'blue' || id === 'grey';
  const displayName = id => id === 'blue' ? 'BLUE' : id === 'grey' ? 'GREY' : 'Rumi';
  const readStored = () => { try { return norm(localStorage.getItem(KEY)); } catch (_) { return 'rumi'; } };
  const writeStored = id => { try { localStorage.setItem(KEY, id); } catch (_) {} };
  const nativeApi = () => window.SheeshPlatform?.rumiOverlay;

  let active = readStored();
  let epoch = 0; // bumps on every user selection so a slow startup reconcile can never overwrite it
  const listeners = new Set();
  const live = new Map(); // element -> BlueArt controller

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rumiArt = () => window.ShytCompanionArt?.svg?.() || '<span class="mc-fallback">♡</span>';
  const blueArt = (o) => window.BlueArt ? window.BlueArt.svg(Object.assign({ expression: 'idle' }, o || {})) : '<span class="mc-fallback">💙</span>';
  const avatarSvg = () => (isJelly(active) ? blueArt({ expression: 'happy' }) : rumiArt());

  function release(el) { const c = live.get(el); if (c) { try { c.destroy(); } catch (_) {} live.delete(el); } }
  function releaseAll() { [...live.keys()].forEach(release); }

  /** Mount a live BLUE into `el` (replacing whatever was there). Returns the controller or null. */
  function paint(el, opts) {
    if (!el || !window.BlueArt || !isJelly(active)) return null;
    release(el);
    const c = window.BlueArt.mount(el, Object.assign({ expression: 'idle', title: displayName(active) }, opts || {}));
    live.set(el, c);
    return c;
  }

  function refreshAvatars() {
    document.querySelectorAll('.rd-rumi-avatar, .rd-avatar-art').forEach(el => { el.innerHTML = avatarSvg(); });
  }

  function emit() {
    document.documentElement.dataset.mascot = active;
    releaseAll();
    listeners.forEach(fn => { try { fn(active); } catch (_) {} });
    refreshAvatars();
    try { window.RumiHome?.renderCharacters?.(); } catch (_) {}
    renderSwitcher();
  }

  /** Select a mascot. Resolves { ok, changed }. A native failure rolls the selection back. */
  async function set(id) {
    if (!IDS.includes(String(id || '').trim().toLowerCase())) return { ok: false, changed: false, error: 'unknown-mascot' };
    const next = norm(id), prev = active;
    epoch++;
    if (next === prev) return { ok: true, changed: false };
    active = next; writeStored(next); emit();
    const api = nativeApi();
    if (api && typeof api.setMascot === 'function') {
      try {
        const res = await api.setMascot(next);
        if (res && res.ok === false && !res.unsupported) throw new Error('native-refused');
      } catch (_) {
        active = prev; writeStored(prev); emit();
        note('Could not switch companion right now. Still ' + displayName(prev) + '.');
        return { ok: false, changed: false, error: 'native-failed' };
      }
    }
    note('Now floating: ' + displayName(next) + '. Only one companion is out at a time.');
    return { ok: true, changed: true };
  }

  /** Native storage wins: it is what the floating service reads. */
  async function reconcile() {
    const api = nativeApi();
    if (!api || typeof api.getMascot !== 'function') return 'browser-only';
    const startedAt = epoch;
    try {
      const res = await api.getMascot();
      if (startedAt !== epoch) return 'superseded-by-user';
      const id = res && typeof res.mascot === 'string' ? res.mascot.trim().toLowerCase() : null;
      if (!id || !IDS.includes(id)) return 'native-unknown';
      if (id !== active) { active = id; writeStored(id); emit(); return 'adopted-native'; }
      return 'in-sync';
    } catch (_) { return 'native-read-failed'; }
  }

  /* ------------------------------------------------------------- switcher UI */
  const root = document.getElementById('rumiHomeView');
  let card = null, feedback = null;
  function note(msg) { if (feedback) feedback.textContent = msg; }

  function buildSwitcher() {
    const home = root && root.querySelector('[data-rh-panel="home"]');
    if (!home || home.querySelector('.mascot-card')) return;
    card = document.createElement('section');
    card.className = 'mascot-card';
    card.setAttribute('aria-label', 'Choose your companion');
    card.innerHTML =
      '<div class="mc-head"><span class="rh-eyebrow">WHO FLOATS WITH YOU?</span><h3>Your companion</h3></div>' +
      '<div class="mc-options" role="radiogroup" aria-label="Floating companion">' +
      '<button type="button" role="radio" class="mc-option" data-mascot-choice="rumi"><span class="mc-art" data-mc-art="rumi"></span><b>Rumi</b><small>Soft, sweet and cuddly</small></button>' +
      '<button type="button" role="radio" class="mc-option" data-mascot-choice="blue"><span class="mc-art" data-mc-art="blue"></span><b>BLUE</b><small>Bouncy, curious jelly</small></button>' +
      '<button type="button" role="radio" class="mc-option" data-mascot-choice="grey"><span class="mc-art" data-mc-art="grey"></span><b>GREY</b><small>Wobbly, curious jelly</small></button>' +
      '</div>' +
      '<p class="mc-note" id="mascotFeedback" role="status" aria-live="polite"></p>' +
      '<button type="button" class="mc-studio-btn" data-open-blue-studio hidden>✨ Open BLUE\'s design studio</button>';
    home.insertBefore(card, home.firstChild);
    feedback = card.querySelector('#mascotFeedback');
    card.querySelector('[data-mc-art="rumi"]').innerHTML = rumiArt();
    card.querySelector('[data-mc-art="blue"]').innerHTML = blueArt({ expression: 'happy' });
    card.querySelector('[data-mc-art="grey"]').innerHTML = blueArt({ expression: 'happy' });
    card.querySelectorAll('[data-mascot-choice]').forEach(b => b.addEventListener('click', () => set(b.dataset.mascotChoice)));
    card.querySelector('[data-open-blue-studio]').addEventListener('click', openStudio);
    card.querySelector('.mc-options').addEventListener('keydown', e => {
      const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
      if (!dir) return;
      e.preventDefault();
      const next = IDS[(IDS.indexOf(active) + dir + IDS.length) % IDS.length];
      set(next).then(() => card.querySelector('[data-mascot-choice="' + next + '"]')?.focus());
    });
  }
  function renderSwitcher() {
    if (!card) return;
    card.dataset.active = active;
    card.querySelectorAll('[data-mascot-choice]').forEach(b => {
      const on = b.dataset.mascotChoice === active;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    const studioBtn = card.querySelector('[data-open-blue-studio]');
    if (studioBtn) studioBtn.hidden = active !== 'blue';
    if (active !== 'blue') closeStudio();
  }

  /* ---------------------------------------------------------- design studio */
  let studio = null, studioCtl = null, studioState = { prop: 'none', pose: 'float' };
  const PROPS = [['none', 'None'], ['headphones', '🎧 Headphones'], ['popcorn', '🍿 Popcorn'], ['book', '📖 Book'], ['graduation_cap', '🎓 Cap'], ['cheer', '✨ Cheer']];
  const POSES = [['float', 'Float'], ['sit', 'Sit'], ['peek', 'Peek'], ['cheer', 'Cheer'], ['curl', 'Curl']];
  const ICONS = [['pet', '💙'], ['feed', '🍓'], ['play', '⭐'], ['home', '🏠'], ['gallery', '🖼️'], ['study', '🎓']];
  const BEHAVIOURS = [
    ['Tap', 'Boings, blushes every third poke and says something slightly lost.'],
    ['Drag', 'Stretches toward your finger; his eyes float behind in the jelly; he re-forms when you let go.'],
    ['Throw', 'Stretches while accelerating, squashes on every edge, bounces and wobbles to rest. Soft hit: a wobble. Medium: surprised. Hard: dizzy.'],
    ['Music', 'Headphones appear, eyes go blissful and the whole body bobs to a beat.'],
    ['Video', 'Eyes widen and scan the screen, popcorn appears, a cool glow flickers over him.'],
    ['Idle', 'Hops on his own, looks around, blinks and gets startled by nothing.']
  ];

  function buildStudio() {
    if (studio || !root || !window.BlueArt) return;
    const A = window.BlueArt;
    studio = document.createElement('div');
    studio.className = 'blue-studio';
    studio.setAttribute('role', 'dialog');
    studio.setAttribute('aria-modal', 'true');
    studio.setAttribute('aria-label', "BLUE's design studio");
    studio.hidden = true;
    studio.innerHTML =
      '<div class="bs-sheet"><header class="bs-head"><div><span class="rh-eyebrow">BLUE · DESIGN STUDIO</span><h2>Meet the jelly</h2></div><button type="button" class="bs-close" data-bs-close aria-label="Close design studio">✕</button></header>' +
      '<div class="bs-stage" id="bsStage" aria-label="Live BLUE preview. Move your finger over him and his eyes follow."></div>' +
      '<p class="bs-caption" id="bsCaption">Normal</p>' +
      '<h3>Expressions <small>eyes, body colour and body language</small></h3><div class="bs-grid" id="bsExpr">' +
      A.EXPRESSIONS.map(e => '<button type="button" class="bs-chip" data-expr="' + e.id + '"><span aria-hidden="true">' + e.emoji + '</span>' + esc(e.label) + '</button>').join('') + '</div>' +
      '<h3>Animation presets</h3><div class="bs-grid bs-grid-sm" id="bsPresets">' +
      A.presetIds().map(id => '<button type="button" class="bs-chip bs-preset" data-preset="' + id + '">' + esc(A.PRESETS[id].label) + '</button>').join('') + '</div>' +
      '<h3>Props &amp; poses</h3><div class="bs-grid bs-grid-sm" id="bsProps">' + PROPS.map(p => '<button type="button" class="bs-chip" data-prop="' + p[0] + '">' + esc(p[1]) + '</button>').join('') + '</div>' +
      '<div class="bs-grid bs-grid-sm" id="bsPoses">' + POSES.map(p => '<button type="button" class="bs-chip" data-pose="' + p[0] + '">' + esc(p[1]) + '</button>').join('') + '</div>' +
      '<h3>Message bubble</h3><div class="bs-bubble-demo"><div class="blue-bubble">Ooh?! What\'s that sound?! It\'s… wiggly! ♪</div></div>' +
      '<h3>Icon style</h3><div class="bs-icons">' + ICONS.map(i => '<span class="blue-icon" title="' + i[0] + '"><i aria-hidden="true">' + i[1] + '</i></span>').join('') + '</div>' +
      '<h3>How he behaves</h3><dl class="bs-behaviours">' + BEHAVIOURS.map(b => '<dt>' + esc(b[0]) + '</dt><dd>' + esc(b[1]) + '</dd>').join('') + '</dl></div>';
    root.appendChild(studio);
    studio.addEventListener('click', e => {
      const t = e.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-bs-close')) return closeStudio();
      if (!studioCtl) return;
      if (t.dataset.expr) { studioCtl.expression(t.dataset.expr); studio.querySelector('#bsCaption').textContent = A.getExpression(t.dataset.expr).label; markSelected(); }
      else if (t.dataset.preset) studioCtl.preset(t.dataset.preset);
      else if (t.dataset.prop) { studioState.prop = t.dataset.prop; studioCtl.set({ prop: studioState.prop }); markSelected(); }
      else if (t.dataset.pose) { studioState.pose = t.dataset.pose; studioCtl.set({ pose: studioState.pose }); markSelected(); }
    });
    studio.addEventListener('keydown', e => { if (e.key === 'Escape') closeStudio(); });
    const stage = studio.querySelector('#bsStage');
    stage.addEventListener('pointermove', e => {
      if (!studioCtl) return; const r = stage.getBoundingClientRect();
      studioCtl.look(((e.clientX - r.left) / r.width - 0.5) * 2, ((e.clientY - r.top) / r.height - 0.5) * 2, 1);
    });
    stage.addEventListener('pointerdown', () => { if (studioCtl) { studioCtl.nudge(); studioCtl.preset('boing'); } });
  }
  function markSelected() {
    if (!studio || !studioCtl) return;
    studio.querySelectorAll('[data-expr]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.expr === studioCtl.options.expression)));
    studio.querySelectorAll('[data-prop]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.prop === studioState.prop)));
    studio.querySelectorAll('[data-pose]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pose === studioState.pose)));
  }
  function openStudio() {
    if (active !== 'blue') return;
    buildStudio();
    if (!studio) return;
    studio.hidden = false;
    studioState = { prop: 'none', pose: 'float' };
    studioCtl = paint(studio.querySelector('#bsStage'), { expression: 'idle', title: 'BLUE live preview' });
    studio.querySelector('#bsCaption').textContent = 'Normal';
    markSelected();
    studio.querySelector('[data-bs-close]').focus();
  }
  function closeStudio() {
    if (!studio || studio.hidden) return;
    studio.hidden = true;
    const stage = studio.querySelector('#bsStage');
    release(stage); studioCtl = null; if (stage) stage.innerHTML = '';
    card?.querySelector('[data-open-blue-studio]')?.focus();
  }

  window.SheeshMascot = {
    IDS, active: () => active, set, reconcile, avatarSvg, paint, release, releaseAll,
    onChange: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    liveCount: () => live.size, openStudio, closeStudio
  };
  document.documentElement.dataset.mascot = active;
  buildSwitcher();
  renderSwitcher();
  reconcile();
})();
