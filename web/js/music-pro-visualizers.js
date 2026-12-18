/* Music Pro — switchable playback visualizers.
 * Modes: cassette · wave · vinyl · classic ("Normal player").
 *
 * The stage is a pure view: switching modes only rebuilds this stage's DOM. It never touches the
 * <audio> elements, the queue or the playback position. Animation honours play/pause (CSS
 * animation-play-state + an ease-out spin-down), the reduced-animation setting and page visibility,
 * and canvas work only runs while visible and playing (battery friendly, ~30 fps).
 */
(function (root) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MODES = [
    { id: 'cassette', label: 'Cassette', icon: 'cassette' },
    { id: 'wave', label: 'Sound wave', icon: 'wave' },
    { id: 'vinyl', label: 'Vinyl', icon: 'vinyl' },
    { id: 'classic', label: 'Normal', icon: 'classic' }
  ];

  /* Rotation with natural spin-down: steady CSS animation while playing; on pause the current angle is read back
     and the element decelerates with an ease-out transition instead of freezing instantly. */
  function setSpin(el, playing, reduced) {
    if (!el) return;
    const angleOf = () => { const m = /matrix\(([^)]+)\)/.exec(getComputedStyle(el).transform || ''); if (!m) return 0; const v = m[1].split(',').map(Number); return Math.atan2(v[1], v[0]) * 180 / Math.PI; };
    if (playing && !reduced) {
      if (el.classList.contains('mp-spinning')) return;
      const a = Number(el.dataset.angle) || 0;
      el.style.transition = 'none'; el.style.transform = ''; el.style.setProperty('--a', a + 'deg');
      el.classList.add('mp-spinning');
    } else if (el.classList.contains('mp-spinning')) {
      const a = angleOf(); el.classList.remove('mp-spinning');
      el.style.transition = 'none'; el.style.transform = 'rotate(' + a + 'deg)';
      void el.offsetWidth;
      const end = reduced ? a : a + 70;
      el.style.transition = reduced ? 'none' : 'transform 1.1s cubic-bezier(.12,.62,.25,1)';
      el.style.transform = 'rotate(' + end + 'deg)';
      el.dataset.angle = String(((end % 360) + 360) % 360);
    }
  }

  /* ───────── stage markup ───────── */
  function reel(cx, id) {
    let spokes = ''; for (let i = 0; i < 6; i++) spokes += '<rect x="-1.6" y="-11.5" width="3.2" height="6.5" rx="1" transform="rotate(' + i * 60 + ')" fill="#f3efe6"/>';
    return '<g transform="translate(' + cx + ' 140)"><circle class="cs-pack" data-pack="' + id + '" r="20" fill="#3a271c"/><circle r="26" fill="none" stroke="#4a362a" stroke-width="1" opacity=".6"/>' +
      '<g class="cs-hub mp-spin-el" data-spin="1"><circle r="13" fill="#e9e4d8"/><circle r="8.6" fill="#1a1613"/>' + spokes + '<circle r="2.6" fill="#e9e4d8"/></g></g>';
  }
  function cassetteHtml(t) {
    const artist = String(t.artist || 'Unknown artist');
    const title = String(t.title || 'Untitled');
    return '<div class="vz-cassette-wrap"><svg class="vz-cassette" viewBox="0 0 400 260" role="img" aria-label="Cassette: ' + esc(title) + '">' +
      '<defs><linearGradient id="csBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4037"/><stop offset=".48" stop-color="#302720"/><stop offset="1" stop-color="#17120f"/></linearGradient><linearGradient id="csLabel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf3df"/><stop offset="1" stop-color="#e4d8bb"/></linearGradient><linearGradient id="csWindow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#211811"/><stop offset="1" stop-color="#090807"/></linearGradient></defs>' +
      '<rect x="10" y="12" width="380" height="244" rx="20" fill="#000" opacity=".35"/><rect x="6" y="6" width="388" height="248" rx="18" fill="url(#csBody)" stroke="#0e0b0a" stroke-width="2"/>' +
      '<g fill="#8b8177"><circle cx="24" cy="24" r="4.5"/><circle cx="376" cy="24" r="4.5"/><circle cx="24" cy="236" r="4.5"/><circle cx="376" cy="236" r="4.5"/></g>' +
      '<rect x="22" y="20" width="356" height="150" rx="10" fill="url(#csLabel)"/><path d="M22 30a10 10 0 0 1 10-10h336a10 10 0 0 1 10 10v10H22z" fill="var(--mp-accent)"/>' +
      '<text x="34" y="36" font-family="Caveat,cursive" font-size="16" font-weight="700" fill="var(--mp-on-accent)">MUSIC PRO · HIGH BIAS 90</text><text x="366" y="36" text-anchor="end" font-family="Caveat,cursive" font-size="16" font-weight="700" fill="var(--mp-on-accent)" opacity=".9">SIDE A</text>' +
      '<text class="cs-title" x="200" y="76" text-anchor="middle" font-family="Caveat,\'Patrick Hand\',cursive" font-size="30" font-weight="700" fill="#2a211b">' + esc(title) + '</text>' +
      '<text class="cs-artist" x="200" y="99" text-anchor="middle" font-family="Caveat,\'Patrick Hand\',cursive" font-size="21" fill="#5a4a3e">' + esc(artist) + '</text>' +
      '<line x1="44" y1="106" x2="356" y2="106" stroke="#b9ab8a" stroke-width="1"/>' +
      '<rect x="92" y="108" width="216" height="64" rx="32" fill="url(#csWindow)" stroke="#0e0b0a" stroke-width="2"/>' +
      reel(142, 'l') + reel(258, 'r') +
      '<path d="M22 172h356l-18 82H40z" fill="#2a2420"/><path d="M96 232 L120 176 H280 L304 232z" fill="#1b1613" stroke="#0e0b0a"/>' +
      '<path class="cs-tape" d="M142 160 L142 196 Q142 206 154 206 L246 206 Q258 206 258 196 L258 160" fill="none" stroke="#9b7254" stroke-width="3.2" stroke-dasharray="6 8"/>' +
      '<path d="M62 181h276" stroke="#5a4b3d" stroke-width="1" opacity=".65"/><rect x="150" y="214" width="100" height="22" rx="6" fill="#120e0c" stroke="#3a312c"/><circle cx="166" cy="225" r="5" fill="#000"/><circle cx="234" cy="225" r="5" fill="#000"/><rect x="186" y="220" width="28" height="10" rx="2" fill="#2a2420"/>' +
      '</svg></div>';
  }
  function vinylHtml(t, art) {
    const artist = String(t.artist || 'Unknown artist');
    const initials = artist.split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
    return '<div class="vz-vinyl-wrap"><div class="vz-plinth"></div><div class="vz-disc mp-spin-el" data-spin="1" role="img" aria-label="Vinyl record for ' + esc(t.title) + '">' +
      '<i class="vz-grooves"></i><i class="vz-sheen"></i><span class="vz-label" style="background-image:url(\'' + esc(art) + '\')"><b class="vz-label-initials">' + esc(initials || '♪') + '</b></span><b class="vz-spindle"></b></div>' +
      '<div class="vz-arm" aria-label="Drag tonearm to seek"><svg viewBox="0 0 120 220" width="100%" height="100%"><circle cx="96" cy="26" r="20" fill="#2a2a2e" stroke="#555"/><circle cx="96" cy="26" r="8" fill="#9a9aa3"/><path d="M96 26 L96 150 L60 196" fill="none" stroke="#c9c9d0" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><rect x="44" y="188" width="30" height="16" rx="3" transform="rotate(35 59 196)" fill="#1d1d20" stroke="#777"/></svg></div></div>';
  }
  function waveHtml(t, art) {
    return '<div class="vz-wave-wrap"><div class="vz-wave-art" style="background-image:url(\'' + esc(art) + '\')"></div><canvas class="vz-wave-canvas" aria-label="Sound wave visualizer"></canvas><span class="vz-wave-badge" role="status"></span></div>';
  }
  function classicHtml(t, art) {
    return '<div class="vz-classic-wrap"><div class="vz-classic-art" style="background-image:url(\'' + esc(art) + '\')"></div></div>';
  }
  function stageHtml(mode, t, art) { return { cassette: cassetteHtml, wave: waveHtml, vinyl: vinylHtml, classic: classicHtml }[mode] ? { cassette: cassetteHtml, wave: waveHtml, vinyl: vinylHtml, classic: classicHtml }[mode](t, art) : classicHtml(t, art); }

  /* ───────── controller ───────── */
  function mount(stage, mode, t, art, api) {
    stage.innerHTML = stageHtml(mode, t, art);
    stage.dataset.mode = mode;
    const spinners = [...stage.querySelectorAll('[data-spin]')];
    const arm = stage.querySelector('.vz-arm');
    const packL = stage.querySelector('[data-pack="l"]'), packR = stage.querySelector('[data-pack="r"]');
    const tape = stage.querySelector('.cs-tape');
    const canvas = stage.querySelector('.vz-wave-canvas'), badge = stage.querySelector('.vz-wave-badge');
    let raf = 0, last = 0, bars = null, smooth = null, dead = false, lastPlaying = null;
    let armDrag = null, discDrag = null;
    const N = 44;

    function update() {
      if (dead) return;
      const playing = api.playing(), p = Math.max(0, Math.min(1, api.progress())), reduced = api.reduced();
      if (playing !== lastPlaying || reduced !== update._r) { lastPlaying = playing; update._r = reduced; spinners.forEach(s => setSpin(s, playing, reduced)); if (tape) tape.style.animationPlayState = playing && !reduced ? 'running' : 'paused'; }
      if (packL) { packL.setAttribute('r', (24 - 11 * p).toFixed(1)); packR.setAttribute('r', (13 + 11 * p).toFixed(1)); }
      if (arm && !armDrag) arm.style.transform = 'rotate(' + (playing ? 7 + p * 23 : -3) + 'deg)';
      stage.classList.toggle('is-playing', playing);
      if (canvas) schedule();
    }
    function levels() { // → { values:Float32Array(N), real:boolean }
      const real = api.levels && api.levels(N);
      if (real) return { values: real, real: true };
      const out = new Float32Array(N), time = performance.now() / 1000, seed = (api.seed() % 97) + 1;
      for (let i = 0; i < N; i++) {
        const f = i / N, env = 0.35 + 0.65 * Math.exp(-f * 2.1);
        const beat = 0.55 + 0.45 * Math.abs(Math.sin(time * (1.6 + seed % 5 * 0.13)));
        out[i] = Math.max(0, Math.min(1, env * (0.28 + 0.72 * Math.abs(Math.sin(time * (1.3 + i * 0.37) + i * seed * 0.21))) * beat));
      }
      return { values: out, real: false };
    }
    function draw(ts) {
      raf = 0; if (dead || !canvas || !canvas.isConnected) return;
      const playing = api.playing(), reduced = api.reduced();
      const active = playing && !document.hidden && !reduced;
      const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) { schedule(); return; }
      const dpr = Math.min(2, root.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      if (ts - last < 32 && active) { raf = root.requestAnimationFrame(draw); return; } last = ts;
      const lv = active ? levels() : { values: new Float32Array(N).fill(0), real: !!(api.levels && api.hasAnalyser && api.hasAnalyser()) };
      if (!smooth) smooth = new Float32Array(N);
      let energy = 0;
      for (let i = 0; i < N; i++) { const target = reduced && playing ? 0.18 + 0.22 * Math.abs(Math.sin(i * 0.5 + api.seed())) : lv.values[i]; smooth[i] += (target - smooth[i]) * (target > smooth[i] ? 0.45 : 0.12); energy += smooth[i]; }
      const ctx2 = canvas.getContext('2d'); ctx2.setTransform(dpr, 0, 0, dpr, 0, 0); ctx2.clearRect(0, 0, w, h);
      const acc = getComputedStyle(stage).getPropertyValue('--mp-accent').trim() || '#ff6a3d';
      const gap = 3, bw = (w - gap * (N - 1)) / N, mid = h / 2;
      const g = ctx2.createLinearGradient(0, 0, 0, h); g.addColorStop(0, acc); g.addColorStop(0.5, '#ffffff'); g.addColorStop(1, acc);
      ctx2.fillStyle = g;
      for (let i = 0; i < N; i++) {
        const bh = Math.max(4, smooth[i] * h * 0.92), x = i * (bw + gap), r = Math.min(bw / 2, 5);
        ctx2.globalAlpha = 0.45 + 0.55 * smooth[i];
        ctx2.beginPath(); (ctx2.roundRect ? ctx2.roundRect(x, mid - bh / 2, bw, bh, r) : ctx2.rect(x, mid - bh / 2, bw, bh)); ctx2.fill();
      }
      ctx2.globalAlpha = 1;
      if (badge) badge.textContent = reduced ? 'Reduced animation' : (api.levels && api.hasAnalyser && api.hasAnalyser()) ? 'Live audio spectrum' : 'Playback-synced animation · not audio-reactive';
      const settled = !active && energy < 0.05;
      if (active || !settled) raf = root.requestAnimationFrame(draw);
    }
    function schedule() { if (!raf && !dead) raf = root.requestAnimationFrame(draw); }
    /* Touch-friendly gestures: scratch/seek by dragging the vinyl, or drag the
       tonearm horizontally to place the needle. The playback engine stays authoritative. */
    const duration = () => Math.max(0, Number(api.duration && api.duration()) || 0);
    const currentTime = () => duration() * Math.max(0, Math.min(1, api.progress()));
    const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
    const disc = stage.querySelector('.vz-disc');
    const angleAt = e => {
      if (!disc) return 0;
      const r = disc.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      return Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
    };
    if (disc && api.seek && duration()) {
      disc.style.touchAction = 'none'; disc.style.cursor = 'grab';
      disc.addEventListener('pointerdown', e => {
        if (e.button !== undefined && e.button !== 0) return;
        discDrag = { id: e.pointerId, angle: angleAt(e), time: currentTime(), moved: false, delta: 0 };
        if (disc.setPointerCapture) disc.setPointerCapture(e.pointerId);
      });
      disc.addEventListener('pointermove', e => {
        if (!discDrag || discDrag.id !== e.pointerId) return;
        let delta = angleAt(e) - discDrag.angle;
        if (delta > 180) delta -= 360; if (delta < -180) delta += 360;
        if (Math.abs(delta) > .2) discDrag.moved = true;
        discDrag.delta += delta; discDrag.angle = angleAt(e);
        if (discDrag.moved) api.seek(clamp(discDrag.time + discDrag.delta / 360 * duration(), 0, duration()));
      });
      const endDisc = e => { if (discDrag && discDrag.id === e.pointerId) discDrag = null; };
      disc.addEventListener('pointerup', endDisc); disc.addEventListener('pointercancel', endDisc);
    }
    if (arm && api.seek && duration()) {
      arm.style.touchAction = 'none'; arm.style.cursor = 'grab';
      arm.addEventListener('pointerdown', e => {
        if (e.button !== undefined && e.button !== 0) return;
        e.stopPropagation(); armDrag = { id: e.pointerId, x: e.clientX, time: currentTime(), moved: false };
        if (arm.setPointerCapture) arm.setPointerCapture(e.pointerId);
      });
      arm.addEventListener('pointermove', e => {
        if (!armDrag || armDrag.id !== e.pointerId) return;
        const dx = e.clientX - armDrag.x;
        if (Math.abs(dx) > 4) armDrag.moved = true;
        if (armDrag.moved) {
          const ratio = clamp(armDrag.time / duration() + dx / Math.max(120, stage.clientWidth) * .85, 0, 1);
          api.seek(ratio * duration()); arm.style.transform = 'rotate(' + (-3 + ratio * 35) + 'deg)';
        }
      });
      const endArm = e => { if (armDrag && armDrag.id === e.pointerId) { armDrag = null; update(); } };
      arm.addEventListener('pointerup', endArm); arm.addEventListener('pointercancel', endArm);
    }
    const onVis = () => update();
    document.addEventListener('visibilitychange', onVis);
    update();
    if (canvas) { schedule(); }
    return { update, destroy() { dead = true; armDrag = discDrag = null; if (raf) root.cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', onVis); } };
  }

  root.MusicProViz = { MODES, mount, setSpin, stageHtml };
})(typeof globalThis !== 'undefined' ? globalThis : this);
