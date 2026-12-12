/*
 * Re-Focus FX: synthesized sound effects, focus music and animated session themes.
 * Everything is generated with the Web Audio API / SVG / CSS, so no audio or image assets ship with the app.
 * Exposes window.RefocusFX.
 */
(() => {
  'use strict';
  const FX = (window.RefocusFX = window.RefocusFX || {});
  const cfg = { sfx: true, sfxVol: 0.8, musicVol: 0.5 };
  let ctx = null, sfxBus = null, musBus = null, cur = null, paused = false;
  const lastPlayed = {};

  // ------------------------------------------------------------ audio primitives (work on live and offline contexts)
  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function tone(c, out, t, f, o = {}) {
    const { d = 0.4, peak = 0.25, a = 0.004, type = 'sine', slide = 0 } = o;
    const osc = c.createOscillator(), g = c.createGain();
    osc.type = type; osc.frequency.setValueAtTime(f, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + a + d);
    env(g, t, a, peak, d); osc.connect(g); g.connect(out);
    osc.start(t); osc.stop(t + a + d + 0.05);
  }
  function bell(c, out, t, f, o = {}) {
    const { d = 1.2, peak = 0.3 } = o;
    [[1, 1, 1], [2.76, 0.32, 0.55], [5.4, 0.1, 0.3], [0.5, 0.22, 1]].forEach(([m, v, dm]) => tone(c, out, t, f * m, { d: d * dm, peak: peak * v }));
  }
  function noiseBuffer(c, secs, kind) {
    const len = Math.max(1, Math.floor(c.sampleRate * secs)), b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    if (kind === 'brown') { let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } }
    else if (kind === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926;
      }
    } else for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function burst(c, out, t, o = {}) {
    const { d = 0.1, peak = 0.2, type = 'bandpass', f = 2000, q = 1, fEnd = 0 } = o;
    const s = c.createBufferSource(); s.buffer = noiseBuffer(c, d + 0.05);
    const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q;
    if (fEnd) fl.frequency.exponentialRampToValueAtTime(fEnd, t + d);
    const g = c.createGain(); env(g, t, 0.004, peak, d);
    s.connect(fl); fl.connect(g); g.connect(out); s.start(t); s.stop(t + d + 0.05);
  }

  // ------------------------------------------------------------ sound effects (tones modelled on the Regain recording)
  const SFX = {
    tap: (c, o, t) => tone(c, o, t, 3000, { d: 0.035, peak: 0.05 }),
    on: (c, o, t) => { tone(c, o, t, 740, { d: 0.07, peak: 0.12 }); tone(c, o, t + 0.05, 1109, { d: 0.1, peak: 0.12 }); },
    off: (c, o, t) => { tone(c, o, t, 740, { d: 0.07, peak: 0.1 }); tone(c, o, t + 0.05, 554, { d: 0.1, peak: 0.1 }); },
    open: (c, o, t) => burst(c, o, t, { d: 0.22, peak: 0.1, f: 300, fEnd: 2600, q: 0.8 }),
    close: (c, o, t) => burst(c, o, t, { d: 0.18, peak: 0.08, f: 2400, fEnd: 300, q: 0.8 }),
    whoosh: (c, o, t) => burst(c, o, t, { d: 0.45, peak: 0.14, f: 400, fEnd: 3200, q: 0.7 }),
    ding: (c, o, t) => bell(c, o, t, 1108, { d: 0.9, peak: 0.28 }),
    sparkle: (c, o, t) => [1175, 1760, 2350].forEach((f, i) => bell(c, o, t + i * 0.11, f, { d: 0.9, peak: 0.22 })),
    bell: (c, o, t) => { bell(c, o, t, 1046, { d: 2.2, peak: 0.32 }); bell(c, o, t + 0.55, 1568, { d: 1.8, peak: 0.2 }); },
    success: (c, o, t) => [700, 780, 880, 990, 1175].forEach((f, i) => tone(c, o, t + i * 0.07, f, { d: 0.28, peak: 0.2, type: 'triangle' })),
    start: (c, o, t) => { bell(c, o, t, 880, { d: 0.8, peak: 0.22 }); bell(c, o, t + 0.14, 1320, { d: 1, peak: 0.24 }); },
    pause: (c, o, t) => tone(c, o, t, 520, { d: 0.18, peak: 0.18, slide: 0.7 }),
    resume: (c, o, t) => tone(c, o, t, 520, { d: 0.18, peak: 0.18, slide: 1.45 }),
    breakStart: (c, o, t) => { tone(c, o, t, 880, { d: 0.25, peak: 0.16, type: 'triangle' }); tone(c, o, t + 0.16, 660, { d: 0.4, peak: 0.16, type: 'triangle' }); },
    breakEnd: (c, o, t) => { tone(c, o, t, 660, { d: 0.25, peak: 0.16, type: 'triangle' }); tone(c, o, t + 0.16, 990, { d: 0.45, peak: 0.18, type: 'triangle' }); },
    shutter: (c, o, t) => { burst(c, o, t, { d: 0.05, peak: 0.35, f: 4000, q: 0.5 }); burst(c, o, t + 0.07, { d: 0.07, peak: 0.25, f: 2500, q: 0.5 }); },
    thud: (c, o, t) => { tone(c, o, t, 130, { d: 0.22, peak: 0.55, slide: 0.35 }); burst(c, o, t, { d: 0.12, peak: 0.22, type: 'lowpass', f: 700 }); },
    stamp: (c, o, t) => { SFX.thud(c, o, t); tone(c, o, t + 0.02, 1900, { d: 0.05, peak: 0.08 }); },
    paper: (c, o, t) => burst(c, o, t, { d: 0.16, peak: 0.1, type: 'highpass', f: 3500, q: 0.6 }),
    tick: (c, o, t) => tone(c, o, t, 4450, { d: 0.012, peak: 0.12 }),
    error: (c, o, t) => { tone(c, o, t, 220, { d: 0.12, peak: 0.16, type: 'square' }); tone(c, o, t + 0.13, 196, { d: 0.18, peak: 0.16, type: 'square' }); },
    pop: (c, o, t) => tone(c, o, t, 600, { d: 0.09, peak: 0.2, slide: 2.2 })
  };

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return ctx; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return null;
    try {
      ctx = new C();
      sfxBus = ctx.createGain(); sfxBus.gain.value = cfg.sfxVol; sfxBus.connect(ctx.destination);
      musBus = ctx.createGain(); musBus.gain.value = 0; musBus.connect(ctx.destination);
    } catch (_) { ctx = null; }
    return ctx;
  }
  FX.config = o => {
    Object.assign(cfg, o || {});
    if (sfxBus) sfxBus.gain.value = cfg.sfxVol;
    if (musBus && cur && !paused) musBus.gain.setTargetAtTime(cfg.musicVol, ctx.currentTime, 0.2);
  };
  FX.unlock = () => { ensure(); };
  FX.sfx = name => {
    if (!cfg.sfx || !SFX[name]) return;
    const now = Date.now(); if (now - (lastPlayed[name] || 0) < 40) return; lastPlayed[name] = now;
    const c = ensure(); if (!c) return;
    try { SFX[name](c, sfxBus, c.currentTime + 0.005); } catch (_) {}
  };
  FX.sfxNames = () => Object.keys(SFX);

  // ------------------------------------------------------------ focus music (generative, nothing is downloaded)
  const isOffline = c => typeof OfflineAudioContext !== 'undefined' && c instanceof OfflineAudioContext;
  function loopNoise(c, kind) {
    const s = c.createBufferSource(); s.buffer = noiseBuffer(c, 4, kind); s.loop = true; return s;
  }
  function startNoise(c, out, kind, filters, gain, extra) {
    const src = loopNoise(c, kind), g = c.createGain(); g.gain.value = gain;
    let node = src;
    filters.forEach(([type, f]) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; node.connect(b); node = b; });
    node.connect(g); g.connect(out); src.start();
    const stops = [() => { try { src.stop(); } catch (_) {} }];
    if (extra) { const s = extra(c, g, out); if (s) stops.push(s); }
    return () => stops.forEach(f => f());
  }
  const MUSIC = {
    lofi(c, out) {
      const bpm = 74, beat = 60 / bpm, chords = [[261.63, 329.63, 392, 493.88], [220, 261.63, 329.63, 392], [174.61, 220, 261.63, 329.63], [196, 246.94, 293.66, 349.23]];
      const pent = [0, 2, 4, 7, 9];
      const bus = c.createGain(); bus.gain.value = 0.9; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600; bus.connect(lp); lp.connect(out);
      const pad = (f, t, d) => [-7, 7].forEach(det => {
        const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = f; o.detune.value = det;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.9); g.gain.setValueAtTime(0.07, t + d - 1.2); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
        o.connect(g); g.connect(bus); o.start(t); o.stop(t + d + 0.05);
      });
      const kick = t => tone(c, bus, t, 120, { d: 0.28, peak: 0.45, slide: 0.35 });
      const snare = t => { burst(c, bus, t, { d: 0.14, peak: 0.12, f: 1800, q: 0.7 }); tone(c, bus, t, 190, { d: 0.08, peak: 0.1 }); };
      const hat = (t, a) => burst(c, bus, t, { d: 0.035, peak: 0.03 * a, type: 'highpass', f: 7500 });
      const pluck = (f, t) => tone(c, bus, t, f, { d: 0.7, peak: 0.07, type: 'triangle' });
      let step = 0, next = c.currentTime + 0.1, timer = 0;
      const horizon = isOffline(c) ? 10 : 0.45;
      const play = (s, t) => {
        const bar = Math.floor(s / 8) % 4, pos = s % 8, ch = chords[bar];
        if (pos === 0) ch.forEach((f, i) => pad(i === 0 ? f / 2 : f, t, beat * 7.6));
        if (pos === 0 || pos === 5) kick(t); if (pos === 2 || pos === 6) snare(t);
        hat(t, pos % 2 ? 0.6 : 1);
        if (Math.random() < 0.4) pluck(ch[0] * 2 * Math.pow(2, pent[Math.floor(Math.random() * 5)] / 12), t + Math.random() * 0.04);
        if (Math.random() < 0.18) burst(c, bus, t, { d: 0.02, peak: 0.02, type: 'highpass', f: 5000 });   // vinyl crackle
      };
      const sched = () => { while (next < c.currentTime + horizon) { play(step, next); next += beat / 2; step++; } };
      sched(); if (!isOffline(c)) timer = setInterval(sched, 120);
      return () => { clearInterval(timer); setTimeout(() => { try { bus.disconnect(); } catch (_) {} }, 1500); };
    },
    rain: (c, out) => startNoise(c, out, 'pink', [['highpass', 500], ['lowpass', 7500]], 0.55, (cc, g) => {
      const timer = isOffline(cc) ? 0 : setInterval(() => { const t = cc.currentTime; burst(cc, out, t, { d: 0.02, peak: 0.03, f: 2500 + Math.random() * 3500, q: 3 }); }, 90);
      return () => clearInterval(timer);
    }),
    ocean: (c, out) => startNoise(c, out, 'brown', [['lowpass', 1000]], 0.4, (cc, g) => {
      const lfo = cc.createOscillator(), depth = cc.createGain(); lfo.frequency.value = 0.11; depth.gain.value = 0.28; lfo.connect(depth); depth.connect(g.gain); lfo.start();
      return () => { try { lfo.stop(); } catch (_) {} };
    }),
    white: (c, out) => startNoise(c, out, 'white', [['lowpass', 9000]], 0.16),
    brown: (c, out) => startNoise(c, out, 'brown', [['lowpass', 2200]], 0.5),
    forest: (c, out) => startNoise(c, out, 'pink', [['lowpass', 1400]], 0.16, cc => {
      let alive = true, t1 = 0;
      const chirp = () => {
        if (!alive) return; const t = cc.currentTime, base = 2200 + Math.random() * 1800, n = 2 + Math.floor(Math.random() * 4);
        for (let i = 0; i < n; i++) tone(cc, out, t + i * 0.09, base * (1 + Math.random() * 0.25), { d: 0.07, peak: 0.05, slide: 1.5 });
        t1 = setTimeout(chirp, 1800 + Math.random() * 4200);
      };
      t1 = setTimeout(chirp, 800);
      return () => { alive = false; clearTimeout(t1); };
    })
  };
  FX.musicList = [['off', 'Off'], ['lofi', 'Lofi Beats'], ['rain', 'Rain'], ['ocean', 'Ocean'], ['forest', 'Forest'], ['white', 'White noise'], ['brown', 'Brown noise']];
  FX.musicName = id => (FX.musicList.find(m => m[0] === id) || FX.musicList[0])[1];
  FX.music = {
    play(id) {
      FX.music.stop(true);
      if (!MUSIC[id]) return;
      const c = ensure(); if (!c) return;
      paused = false; musBus.gain.cancelScheduledValues(c.currentTime); musBus.gain.setTargetAtTime(cfg.musicVol, c.currentTime, 0.4);
      try { cur = { id, stop: MUSIC[id](c, musBus) }; } catch (_) { cur = null; }
    },
    stop(quick) {
      if (!cur) return; const c = ctx, old = cur; cur = null;
      if (c) { musBus.gain.cancelScheduledValues(c.currentTime); musBus.gain.setTargetAtTime(0, c.currentTime, quick ? 0.03 : 0.25); }
      setTimeout(() => { try { old.stop(); } catch (_) {} }, quick ? 120 : 1200);
    },
    pause() { if (cur && ctx) { paused = true; musBus.gain.setTargetAtTime(0, ctx.currentTime, 0.15); } },
    resume() { if (cur && ctx) { paused = false; ensure(); musBus.gain.setTargetAtTime(cfg.musicVol, ctx.currentTime, 0.3); } },
    current: () => (cur ? cur.id : 'off')
  };

  /** Render one effect/music loop offline (used by tests): resolves to a Float32Array. */
  FX._render = async (name, secs) => {
    const OAC = window.OfflineAudioContext; const sr = 22050;
    const c = new OAC(1, Math.floor(sr * secs), sr), out = c.destination;
    if (SFX[name]) SFX[name](c, out, 0.01); else if (MUSIC[name]) { const g = c.createGain(); g.gain.value = 0.6; g.connect(out); MUSIC[name](c, g); }
    const buf = await c.startRendering(); return buf.getChannelData(0);
  };

  // ------------------------------------------------------------ session themes (SVG + CSS, animated)
  const rng = seed => { let s = seed >>> 0; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };
  const stars = (n, seed, h) => { const r = rng(seed); let o = ''; for (let i = 0; i < n; i++) o += '<i class="st" style="left:' + (r() * 100).toFixed(1) + '%;top:' + (r() * h).toFixed(1) + '%;--d:' + (r() * 5).toFixed(2) + 's;--s:' + (1 + r() * 2.2).toFixed(1) + 'px"></i>'; return o; };
  const motes = (n, seed, color) => { const r = rng(seed); let o = ''; for (let i = 0; i < n; i++) o += '<i class="mote" style="left:' + (r() * 100).toFixed(1) + '%;top:' + (30 + r() * 70).toFixed(1) + '%;--d:' + (r() * 8).toFixed(1) + 's;--t:' + (7 + r() * 8).toFixed(1) + 's;--s:' + (2 + r() * 4).toFixed(1) + 'px;background:' + color + '"></i>'; return o; };
  function pines(color, n, seed, hmin, hmax, y) {
    const r = rng(seed); let d = '';
    for (let i = 0; i < n; i++) {
      const x = (i + r() * 0.8) * (400 / n), h = hmin + r() * (hmax - hmin), w = h * 0.42;
      for (let k = 0; k < 3; k++) {
        const top = y - h + (h * k * 0.26), base = y - h + (h * (0.45 + k * 0.28)), ww = w * (0.5 + k * 0.28);
        d += 'M' + x.toFixed(1) + ' ' + top.toFixed(1) + 'L' + (x + ww).toFixed(1) + ' ' + base.toFixed(1) + 'L' + (x - ww).toFixed(1) + ' ' + base.toFixed(1) + 'Z';
      }
      d += 'M' + (x - 2).toFixed(1) + ' ' + (y - h * 0.1).toFixed(1) + 'h4v' + (h * 0.12).toFixed(1) + 'h-4Z';
    }
    return '<svg class="tr" viewBox="0 0 400 200" preserveAspectRatio="xMidYMax slice"><path d="' + d + 'M0 ' + y + 'H400V200H0Z" fill="' + color + '"/></svg>';
  }
  function hills(layers) {
    return '<svg class="hl" viewBox="0 0 400 300" preserveAspectRatio="xMidYMax slice">' + layers.map(([c, y, a, f], i) => {
      let d = 'M0 ' + y; for (let x = 0; x <= 400; x += 20) d += 'L' + x + ' ' + (y + Math.sin(x / (40 + i * 12) + f) * a).toFixed(1); return '<path d="' + d + 'V300H0Z" fill="' + c + '"/>';
    }).join('') + '</svg>';
  }
  function books(seed) {
    const r = rng(seed), pal = ['#7a3b2a', '#a8642e', '#c79a4a', '#4d6a4a', '#37506b', '#6a3f5c', '#8c5b3a', '#d6b46a', '#5a4632'];
    let o = '<svg class="bk" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">';
    for (let row = 0; row < 6; row++) {
      const y = 20 + row * 48; let x = -4;
      while (x < 404) { const w = 9 + r() * 12, h = 28 + r() * 16; o += '<rect x="' + x.toFixed(1) + '" y="' + (y + 44 - h).toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + pal[Math.floor(r() * pal.length)] + '" rx="1"/>'; x += w + 0.6; }
      o += '<rect x="0" y="' + (y + 44) + '" width="400" height="4" fill="#2a1a0e"/>';
    }
    return o + '</svg>';
  }
  const drops = (n, seed) => { const r = rng(seed); let o = ''; for (let i = 0; i < n; i++) o += '<i class="rd" style="left:' + (r() * 100).toFixed(1) + '%;--d:' + (r() * 2).toFixed(2) + 's;--t:' + (0.7 + r() * 0.9).toFixed(2) + 's;height:' + (18 + r() * 34).toFixed(0) + 'px"></i>'; return o; };
  const bokeh = (n, seed, cols) => { const r = rng(seed); let o = ''; for (let i = 0; i < n; i++) { const s = 30 + r() * 80; o += '<i class="bo" style="left:' + (r() * 100).toFixed(1) + '%;top:' + (r() * 100).toFixed(1) + '%;width:' + s.toFixed(0) + 'px;height:' + s.toFixed(0) + 'px;--d:' + (r() * 6).toFixed(1) + 's;background:' + cols[Math.floor(r() * cols.length)] + '"></i>'; } return o; };

  const THEMES = [
    { id: 'aurora', name: 'Aurora', group: 'Nature', html: () => '<div class="th th-aurora"><div class="sky"></div>' + stars(70, 11, 62) + '<div class="au"><i></i><i></i><i></i></div>' + pines('#04120f', 16, 3, 40, 78, 190) + pines('#020a08', 11, 9, 60, 110, 200) + '</div>' },
    { id: 'night', name: 'Starry night', group: 'Nature', html: () => '<div class="th th-night"><div class="sky"></div>' + stars(110, 5, 70) + '<i class="shoot"></i><div class="moon"></div>' + pines('#050914', 14, 21, 50, 95, 195) + '</div>' },
    { id: 'library', name: 'Library', group: 'Nature', html: () => '<div class="th th-library">' + books(7) + '<div class="glow"></div><div class="rays"></div>' + motes(22, 4, '#ffe2a8') + '<div class="vig"></div></div>' },
    { id: 'forest', name: 'Forest morning', group: 'Nature', html: () => '<div class="th th-forest"><div class="sky"></div><div class="rays"></div>' + hills([['#1f6b3a', 150, 14, 0], ['#17552e', 190, 16, 1.7], ['#0f3d21', 235, 14, 3.1]]) + pines('#082a17', 12, 33, 55, 105, 205) + motes(18, 8, '#d9ff9a') + '</div>' },
    { id: 'sunset', name: 'Sunset', group: 'Nature', html: () => '<div class="th th-sunset"><div class="sky"></div><div class="sun"></div>' + hills([['#5a2a55', 170, 10, 0], ['#3b1c45', 205, 12, 2.4], ['#241233', 245, 8, 4.1]]) + '<div class="water"><i></i><i></i><i></i><i></i></div></div>' },
    { id: 'rain', name: 'Rainy window', group: 'Cozy', html: () => '<div class="th th-rain"><div class="sky"></div>' + bokeh(9, 13, ['#ffb86b88', '#6bd4ff66', '#ff6bd466']) + drops(46, 6) + '<div class="vig"></div></div>' },
    { id: 'lofi', name: 'Lofi city', group: 'Cozy', html: () => '<div class="th th-lofi"><div class="sky"></div>' + bokeh(12, 19, ['#ff7ad9aa', '#7ab8ffaa', '#ffd27aaa']) + stars(30, 2, 45) + '<div class="vig"></div></div>' },
    { id: 'plain', name: 'Deep green', group: 'Cozy', html: () => '<div class="th th-plain"><div class="sky"></div>' + motes(14, 1, '#9dff8a') + '</div>' }
  ];
  FX.themes = THEMES.map(t => ({ id: t.id, name: t.name, group: t.group }));
  FX.themeHtml = id => (THEMES.find(t => t.id === id) || THEMES[0]).html();
  FX.themeName = id => (THEMES.find(t => t.id === id) || THEMES[0]).name;
})();
