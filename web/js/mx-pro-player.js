/* MX Pro — the player. Gestures, controls, speed, aspect modes, audio engine (EQ / stereo / boost / reverb),
   subtitles, panels (More grid, Equalizer, Audio, Subtitles, Queue, Information, Display), resume, lock, A-B repeat. */
(() => {
  'use strict';
  const M = window.MxProCore;
  if (!M || window.MxProPlayer) return;
  const doc0 = document;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PI = {
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>', more: '<circle cx="12" cy="5" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="19" r="1.6" fill="currentColor"/>',
    shot: '<path d="M4 8V6.500A2.500 2.500 0 0 1 6.500 4H8M16 4h1.500A2.500 2.500 0 0 1 20 6.500V8M20 16v1.500a2.500 2.500 0 0 1-2.500 2.500H16M8 20H6.500A2.500 2.500 0 0 1 4 17.500V16"/><circle cx="12" cy="12" r="3.200"/>', head: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3.500" y="14" width="4" height="6.500" rx="1.500"/><rect x="16.500" y="14" width="4" height="6.500" rx="1.500"/>',
    rot: '<rect x="6.500" y="6.500" width="11" height="11" rx="1.800" transform="rotate(45 12 12)"/><path d="M4.500 10a8 8 0 0 1 4-5M19.500 14a8 8 0 0 1-4 5"/>', eq: '<path d="M5 20V12M5 8V4M12 20v-3M12 13V4M19 20V9M19 5V4"/><circle cx="5" cy="10" r="2" fill="currentColor"/><circle cx="12" cy="15" r="2" fill="currentColor"/><circle cx="19" cy="7" r="2" fill="currentColor"/>', next: '<path d="M8 5l9 7-9 7z" class="mx-fill"/>',
    night: '<path d="M20 14.500A8.500 8.500 0 0 1 9.500 4 8.500 8.500 0 1 0 20 14.500z" class="mx-fill"/><path d="M15 3.500v3M13.500 5h3" stroke-width="1.400"/>', edit: '<path d="m4 20 1-4L16.500 4.500a2.100 2.100 0 0 1 3 3L8 19z"/><path d="m14.500 6.500 3 3"/>', shuffle: '<path d="M4 7h3.500c5 0 4 10 9 10H20M4 17h3.500c1.500 0 2.500-1 3.200-2.500M13.300 9.500C14 8 15 7 16.500 7H20M17.500 4.500 20 7l-2.500 2.500M17.500 14.500 20 17l-2.500 2.500"/>', loop: '<path d="M4 11V9a3 3 0 0 1 3-3h12M16 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H5M8 21l-3-3 3-3"/>',
    mute: '<path d="M4 10v4h3.500L12 18V6L7.500 10zM16 9.500l5 5M21 9.500l-5 5"/>', sound: '<path d="M4 10v4h3.500L12 18V6L7.500 10zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>', timer: '<circle cx="12" cy="13.500" r="7"/><path d="M12 10v4l2.500 1.500M9.500 3h5M12 3v3.500"/>', ab: '<path d="M4 17.500 8 7l4 10.500M5.200 14h5.600M14 7v10.500h3a2.500 2.500 0 0 0 0-5h-3M14 12.500h3a2.200 2.200 0 0 0 0-4.500h-3"/>', mirror: '<path d="M12 3v18" stroke-dasharray="2 2.500"/><path d="M9 7 3.500 17H9zM15 7l5.500 10H15z"/>', vflip: '<path d="M3 12h18" stroke-dasharray="2 2.500"/><path d="M7 9 17 3.500V9zM7 15l10 5.500V15z"/>',
    prev: '<path d="M7 5v14M18 5v14L9 12z" class="mx-fill" stroke="none"/><rect x="5.500" y="5" width="2" height="14" class="mx-fill"/>', nextb: '<rect x="16.500" y="5" width="2" height="14" class="mx-fill"/><path d="M6 5l9 7-9 7z" class="mx-fill"/>', pause: '<rect x="6" y="5" width="4.200" height="14" rx="1" class="mx-fill"/><rect x="13.800" y="5" width="4.200" height="14" rx="1" class="mx-fill"/>', playb: '<path d="M7 4.500v15l13-7.500z" class="mx-fill"/>',
    lock: '<rect x="5" y="10.500" width="14" height="10" rx="2"/><path d="M8 10.500V8a4 4 0 0 1 8 0"/><circle cx="12" cy="15.500" r="1.200" fill="currentColor"/>', locked: '<path d="M7 10V8a5 5 0 0 1 10 0v2h1.500A1.500 1.500 0 0 1 20 11.500v8a1.500 1.500 0 0 1-1.500 1.500h-13A1.500 1.500 0 0 1 4 19.500v-8A1.500 1.500 0 0 1 5.500 10zM9.200 10h5.600V8a2.800 2.800 0 0 0-5.600 0z" class="mx-fill"/>',
    pip: '<rect x="3" y="5" width="18" height="14" rx="1.800"/><rect x="12" y="11.500" width="7" height="5.500" rx="1" class="mx-fill"/>', ar1: '<rect x="3.500" y="5" width="17" height="14" rx="1.500" fill="none"/><rect x="11" y="5" width="2" height="14" class="mx-fill" stroke="none"/><rect x="5" y="7" width="4.500" height="10" class="mx-fill" stroke="none"/><rect x="14.500" y="7" width="4.500" height="10" class="mx-fill" stroke="none"/>', ar2: '<rect x="3.500" y="5" width="17" height="14" rx="1.500"/><path d="M7 12h10M7 12l2.500-2.500M7 12l2.500 2.500M17 12l-2.500-2.500M17 12l-2.500 2.500"/>',
    audio: '<path d="M9 18V6l10-2v12"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>', sub: '<rect x="3.500" y="5.500" width="17" height="13" rx="2.500"/><path d="M6.500 12h2.500M11 12h6.500M6.500 15h5.500M14 15h3.500"/>', queue: '<path d="M4 7h16M4 12h10M4 17h6"/><path d="M15.500 14v6l5-3z" class="mx-fill"/>', aspect: '<rect x="3.500" y="6" width="17" height="12" rx="1.500"/><rect x="12" y="9" width="6" height="6" class="mx-fill"/>', display: '<rect x="4" y="4.500" width="16" height="6" rx="1.500"/><rect x="4" y="13.500" width="16" height="6" rx="1.500"/><path d="M8 7.500h8M8 16.500h8"/>', bookmark: '<path d="M7 4h10v16l-5-3.500L7 20z"/><path d="M9.500 4v9"/>',
    cut: '<rect x="3.500" y="4.500" width="17" height="15" rx="2"/><path d="M10 9v6l5-3z" class="mx-fill"/>', heart: '<path d="M12 20s-7.500-4.500-7.500-10A4.200 4.200 0 0 1 12 7.500 4.200 4.200 0 0 1 19.500 10c0 5.500-7.500 10-7.500 10z"/>', heartF: '<path d="M12 20s-7.500-4.500-7.500-10A4.200 4.200 0 0 1 12 7.500 4.200 4.200 0 0 1 19.500 10c0 5.500-7.500 10-7.500 10z" class="mx-fill"/>', addpl: '<path d="M4 7h11M4 12h11M4 17h6M17 13v7M13.500 16.500h7"/>', info: '<path d="M4 7h2M9 7h11M4 12h2M9 12h11M4 17h2M9 17h11"/>', share: '<circle cx="18" cy="5.500" r="2.500"/><circle cx="6" cy="12" r="2.500"/><circle cx="18" cy="18.500" r="2.500"/><path d="m8.300 10.800 7.400-4.100M8.300 13.200l7.400 4.100"/>', bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.6.5 1 1.200 1 2v.100h5v-.100c0-.8.400-1.500 1-2A6 6 0 0 0 12 3z"/>', chev: '<circle cx="12" cy="12" r="8.500"/><path d="m10.500 8 4 4-4 4"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>', vol: '<path d="M4 10v4h3.500L12 18V6L7.500 10zM15.500 9a4 4 0 0 1 0 6"/>', reset: '<path d="M4 12a8 8 0 1 0 2.600-5.900L4 8.500"/><path d="M4 4v4.500h4.500"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', down: '<path d="m6 9 6 6 6-6"/>', ff: '<path d="M4 6v12l8-6zM12 6v12l8-6z" class="mx-fill"/>', settings: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>', dec: '<rect x="6" y="6" width="12" height="12" rx="1.500"/><rect x="9.500" y="9.500" width="5" height="5"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>', minus: '<path d="M5 12h14"/>', plus: '<path d="M12 5v14M5 12h14"/>', mic: '<path d="M4 10v4h3.500L12 18V6L7.500 10z"/>'
  };
  const pic = n => '<svg viewBox="0 0 24 24" aria-hidden="true">' + (PI[n] || '') + '</svg>';

  let C = null, R = null, v = null, list = [], idx = 0, cur = null;
  let ac = null, nodes = null, cues = [], subName = '', subOn = true, subTracks = [];
  const T = { show: true, locked: false, hideT: 0, ab: null, loop: 'off', shuffle: false, mute: false, night: false, mirror: false, vflip: false, speed: 1, aspect: 'original', zoom: 1, panX: 0, panY: 0, bright: 100, vol: 100, stereo: 'stereo', sync: 0, sleep: 0, sleepT: 0, sleepEnd: false, bg: false, expanded: false, panel: '', land: false, saveT: 0, resumeShown: false, rotFallback: false, alive: false, audioOnly: false, subDelay: 0, trackDisabled: false, ended: false, longSpeed: false, preSpeed: 1 };
  const disp = () => C.S.settings.display;
  const dur = () => (v && isFinite(v.duration) ? v.duration : (cur && cur.duration) || 0);

  /* ───────── DOM ───────── */
  function build() {
    R.innerHTML = '<div class="mx-pstage"><video playsinline webkit-playsinline preload="auto"></video><div class="mx-bgart" hidden>' + pic('audio') + '</div><div class="mx-subs"><span></span></div></div><div class="mx-bright"></div><div class="mx-shield"></div>' +
      '<div class="mx-top"><div class="mx-trow1"><button class="mx-ib" data-p="back" aria-label="Back">' + pic('back') + '</button><div class="mx-title"></div><button class="mx-hw" data-p="decoder">HW</button><button class="mx-ib" data-p="more" aria-label="More">' + pic('more') + '</button></div><div class="mx-trow2"></div></div>' +
      '<button class="mx-lockbtn mx-hide" data-p="unlock" aria-label="Unlock">' + pic('locked') + '</button>' +
      '<div class="mx-bot"><div class="mx-seek"><span class="mx-el">00:00</span><div class="mx-track"><i></i><u></u><b></b></div><span class="mx-rm">-00:00</span></div><div class="mx-ctl"><button class="mx-lock" data-p="lock" aria-label="Lock controls">' + pic('lock') + '</button><div class="mx-mid"><button data-p="prev" aria-label="Previous">' + pic('prev') + '</button><button class="mx-pp" data-p="pp" aria-label="Play or pause">' + pic('playb') + '</button><button data-p="next" aria-label="Next">' + pic('nextb') + '</button></div><span style="flex:1"></span><button class="mx-ar" data-p="ar" aria-label="Aspect ratio">' + pic('ar1') + '</button><button class="mx-pip" data-p="pip" aria-label="Picture in picture">' + pic('pip') + '</button></div></div>' +
      '<div class="mx-ind l" hidden></div><div class="mx-ind r" hidden></div><div class="mx-seekind" hidden></div><div class="mx-big" hidden></div><div class="mx-spd" hidden></div><div class="mx-ab" hidden></div><div class="mx-resume" hidden><button data-p="rx" aria-label="Dismiss">' + pic('x') + '</button><span>Continue from where you stopped.</span><button class="mx-so" data-p="startover">START OVER</button></div><div class="mx-pnl" id="mxPnl"></div>';
    v = R.querySelector('video'); bindVideo(); bindGestures(); bindButtons(); toolbar();
  }
  const q = s => R.querySelector(s);
  const ICONS_TOOL = { speed: null, shot: 'shot', head: 'head', rot: 'rot', eq: 'eq' };

  /* top toolbar: compact row + expanded labelled row */
  function toolbar() {
    const row = q('.mx-trow2'); const sc = disp().shortcuts; const on = k => sc[k] !== false;
    row.classList.toggle('mx-tall', T.expanded);
    if (!T.expanded) {
      row.innerHTML = (on('pbSpeedBtn') ? '<button class="mx-ti mx-x1" data-t="speed">' + Math.round(T.speed * 100) / 100 + 'X</button>' : '') + (on('screenshot') ? '<button class="mx-ti" data-t="shot" aria-label="Screenshot">' + pic('shot') + '</button>' : '') + (on('bgPlay') ? '<button class="mx-ti' + (T.bg ? ' mx-act' : '') + '" data-t="head" aria-label="Background play">' + pic('head') + '</button>' : '') + (on('rotation') && disp().rotationBtn ? '<button class="mx-ti" data-t="rot" aria-label="Rotate">' + pic('rot') + '</button>' : '') + (on('equalizer') ? '<button class="mx-ti mx-eq" data-t="eq" aria-label="Equalizer"><span class="mx-ec">' + pic('eq') + '</span></button>' : '') + '<button class="mx-ti" data-t="expand" aria-label="More options">' + pic('next') + '</button>';
    } else {
      const items = [['night', 'Night Mode', 'night', T.night], ['customise', 'Customise Items', 'edit'], ['shuffle', 'Shuffle', 'shuffle', T.shuffle], ['loop', 'Loop', 'loop', T.loop !== 'off'], ['mute', 'Mute', T.mute ? 'mute' : 'sound', T.mute], ['sleep', 'Sleep Timer', 'timer', T.sleep], ['abRepeat', 'A-B Repeat', 'ab', !!T.ab], ['mirror', 'Mirror Mode', 'mirror', T.mirror], ['vflip', 'Vertical Flip', 'vflip', T.vflip]].filter(i => on(i[0]) || i[0] === 'customise');
      row.innerHTML = items.map(i => '<button class="mx-ti' + (i[3] ? ' mx-act' : '') + '" data-t="' + i[0] + '">' + pic(i[2]) + '<label>' + (i[0] === 'loop' && T.loop !== 'off' ? (T.loop === 'one' ? 'Loop: One' : 'Loop: All') : i[1]) + '</label></button>').join('') + '<button class="mx-ti" data-t="collapse" aria-label="Back">' + '<svg viewBox="0 0 24 24" style="transform:rotate(180deg)">' + PI.next + '</svg></button>';
    }
  }

  /* ───────── video wiring ───────── */
  function bindVideo() {
    v.addEventListener('timeupdate', onTime); v.addEventListener('loadedmetadata', onMeta); v.addEventListener('play', () => { claimSession(); syncPP(); }); v.addEventListener('pause', () => { updateSession(); syncPP(); }); v.addEventListener('ended', onEnded); v.addEventListener('error', onError); v.addEventListener('waiting', () => {}); v.addEventListener('seeked', () => renderSub());
    v.addEventListener('resize', layout);
  }
  function onMeta() {
    if (!cur || !T.alive) return; if (!cur.duration || !cur.w) { cur.duration = v.duration || cur.duration; cur.w = v.videoWidth || cur.w; cur.h = v.videoHeight || cur.h; C.dbPut(cur).catch(() => {}); }
    layout(); const h = C.hist(cur.id); const pos = M.resumeAt(h, v.duration); const mode = C.S.settings.resume; const first = !(C.S.settings.resumeFirst && idx > 0 && !T.explicitResume);
    if (pos && T.wantResume && mode !== 'no' && first) { v.currentTime = pos; if (mode === 'ask' || mode === undefined) showResume(); }
    T.wantResume = false; if (h.speed && C.S.settings.rememberSel) setSpeed(h.speed, true); else setSpeed(C.S.settings.defaultSpeed || 1, true);
    q('.mx-title').textContent = M.stripExt(cur.name); updateSeek(); v.play().catch(() => syncPP());
    if (T.fadeStart && C.S.settings.fadeStart) fade();
  }
  function onTime() {
    if (!T.alive || !cur) return; updateSeek(); renderSub(); const t = v.currentTime;
    const w = M.abWrap(T.ab, t); if (w != null) v.currentTime = w;
    const now = Date.now(); if (now - T.saveT > 1500) { T.saveT = now; const h = C.hist(cur.id); h.pos = t; h.last = now; h.dur = dur(); h.done = false; C.save(); }
  }
  function onEnded() {
    if (!cur || !T.alive) return; const h = C.hist(cur.id); h.pos = 0; h.done = true; h.last = Date.now(); C.save();
    if (T.sleepEnd) { T.sleepEnd = false; T.sleep = 0; toast('Sleep timer: playback stopped'); syncPP(); return; }
    const n = M.nextIndex(list.length, idx, { loop: T.loop, shuffle: T.shuffle }); if (n >= 0) return load(n, {}); T.ended = true; syncPP(); if (C.S.settings.backToList) exit(); else showControls(true);
  }
  function onError() { if (!cur || !T.alive) return; toast('Can’t play this file'); if (C.S.settings.suppressErr) { const n = M.nextIndex(list.length, idx, {}); if (n >= 0) load(n, {}); } }
  function syncPP() { const b = q('.mx-pp'); if (b) b.innerHTML = pic(v.paused ? 'playb' : 'pause'); if (T.alive && R.classList.contains('mx-off')) window.dispatchEvent(new Event('mxpro-mini')); }

  function load(i, o) {
    o = o || {}; if (cur && v.currentTime > 0) { const h = C.hist(cur.id); h.pos = v.currentTime; h.last = Date.now(); C.save(); }
    idx = Math.max(0, Math.min(list.length - 1, i)); cur = list[idx]; T.ended = false; T.ab = null; cues = []; subName = ''; subTracks = []; subOn = true; renderSub(); abBadge();
    T.wantResume = !!o.resume; T.explicitResume = !!o.resume; hideResume(); q('.mx-title').textContent = M.stripExt(cur.name);
    q('.mx-bgart').hidden = !(cur.kind === 'audio' || T.audioOnly); v.style.visibility = cur.kind === 'audio' || T.audioOnly ? 'hidden' : 'visible';
    v.src = C.blobUrl(cur); v.load(); C.touch(cur.id); T.fadeStart = true; applyAudio();
  }
  // Music Pro is the single MediaSession owner. It delegates controls while
  // this player is active, then restores its own session when playback ends.
  const session = {
    actions: {
      play: () => v?.play(), pause: () => v?.pause(), stop: () => v?.pause(),
      nexttrack: () => next(), previoustrack: () => prev(),
      seekbackward: d => { if (v) v.currentTime = Math.max(0, v.currentTime - (d?.seekOffset || 10)); },
      seekforward: d => { if (v) v.currentTime = Math.min(dur(), v.currentTime + (d?.seekOffset || 10)); },
      seekto: d => { if (v && Number.isFinite(d?.seekTime)) v.currentTime = Math.max(0, Math.min(dur(), d.seekTime)); }
    },
    onInterrupted: () => { if (v && !v.paused) v.pause(); }
  };
  function claimSession() { window.__MusicPro?.claimExternalSession?.(session); updateSession(); }
  function updateSession() {
    if (!cur || !v) return;
    const metadata = { title: M.stripExt(cur.name), artist: cur.folder, artwork: cur.thumb ? [{ src: cur.thumb, sizes: '320x200', type: 'image/jpeg' }] : [] };
    window.__MusicPro?.updateExternalSession?.(session, C.S.settings.mediaButtons ? metadata : null, C.S.settings.mediaButtons ? (v.paused ? 'paused' : 'playing') : 'none');
  }
  const next = () => { const n = M.nextIndex(list.length, idx, { loop: T.loop === 'one' ? 'all' : T.loop, shuffle: T.shuffle }); if (n >= 0) load(n, {}); else toast('This is the last video'); };
  function prev() { if (C.S.settings.smartPrev && v.currentTime > 3) { v.currentTime = 0; return; } if (idx > 0) load(idx - 1, {}); else v.currentTime = 0; }

  /* layout / aspect */
  function layout() {
    if (!v || !cur || !T.alive || !q('.mx-pstage')) return; const st = q('.mx-pstage'); const cw = st.clientWidth || R.clientWidth, ch = st.clientHeight || R.clientHeight; const vw = v.videoWidth || cur.w || 16, vh = v.videoHeight || cur.h || 9; let w, h;
    const fit = M.videoBox('fit', vw, vh, cw, ch);
    if (T.aspect === 'original') { const d = window.devicePixelRatio || 1; w = vw / d; h = vh / d; const s = Math.min(1, cw / w, ch / h); w *= s; h *= s; if (d === 1 && vw < cw && vh < ch) { w = vw; h = vh; } }
    else if (T.aspect === '16:9' || T.aspect === '4:3') { const r = T.aspect === '16:9' ? 16 / 9 : 4 / 3; const b = M.videoBox('fit', r * 100, 100, cw, ch); w = b.w; h = b.h; }
    else { const b = M.videoBox(T.aspect, vw, vh, cw, ch); w = b.w; h = b.h; }
    if (T.aspect === 'fit') { w = fit.w; h = fit.h; }
    v.style.width = w + 'px'; v.style.height = h + 'px'; v.style.objectFit = T.aspect === 'stretch' ? 'fill' : 'contain';
    v.style.transform = 'translate(calc(-50% + ' + T.panX + 'px), calc(-50% + ' + T.panY + 'px)) scale(' + (T.zoom * (T.mirror ? -1 : 1)) + ', ' + (T.zoom * (T.vflip ? -1 : 1)) + ')';
    const b = q('.mx-ar'); if (b) b.innerHTML = pic(T.aspect === 'original' ? 'ar1' : 'ar2'); renderSubStyle();
  }
  function setAspect(a, silent) { T.aspect = a; T.zoom = 1; T.panX = T.panY = 0; layout(); if (!silent) bigText((M.ASPECTS.find(x => x.id === a) || { label: a }).label); }
  function cycleAspect() { if (C.S.settings.quickZoom) setAspect(T.aspect === 'fit' ? 'original' : 'fit'); else setAspect(M.nextAspect(T.aspect)); }
  let bigT = 0; function bigText(t) { const b = q('.mx-big'); b.textContent = t; b.hidden = false; b.style.opacity = 1; clearTimeout(bigT); bigT = setTimeout(() => { b.style.opacity = 0; setTimeout(() => { b.hidden = true; }, 300); }, 700); }

  /* speed */
  function setSpeed(s, silent) { T.speed = M.clampSpeed(s); v.playbackRate = T.speed; if (cur && !silent) { C.hist(cur.id).speed = T.speed; C.save(); } toolbar(); if (T.panel === 'speed') renderPanel(); }
  function speedOverlay(s, on) {
    const el = q('.mx-spd'); if (!on) { el.hidden = true; return; } el.hidden = false; const f = M.fracFromSpeed(s);
    el.innerHTML = '<div class="mx-sr"><span>0.25x</span><div class="mx-st"><i></i>' + M.SPEED_TICKS.map(t => '<em class="' + (Math.abs(t - s) < 0.01 ? 'mx-on' : '') + '" style="left:' + M.fracFromSpeed(t) * 100 + '%">' + t.toFixed(1) + 'x</em>').join('') + '<b style="left:' + f * 100 + '%"></b></div><span style="' + (s >= 3.95 ? 'color:var(--mx-blue2)' : '') + '">4.0x</span></div><div class="mx-sl2">' + pic('ff').replace('<svg', '<svg width="10" height="10"') + '<span>' + M.fmtSpeedShort(s) + ' Speed Playing</span></div>';
  }

  /* seek bar */
  function updateSeek() {
    if (!v || T.dragging || !T.alive || !q('.mx-track')) return; const d = dur(), t = v.currentTime || 0; const f = d ? Math.min(1, t / d) : 0;
    q('.mx-track u').style.width = f * 100 + '%'; q('.mx-track b').style.left = f * 100 + '%'; q('.mx-el').textContent = M.fmtClock(t); q('.mx-rm').textContent = disp().remaining ? M.fmtRemain(t, d) : M.fmtClock(d);
  }
  function bindTrack() {
    const tr = q('.mx-track'); const at = e => { const r = tr.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    const upd = f => { q('.mx-track u').style.width = f * 100 + '%'; q('.mx-track b').style.left = f * 100 + '%'; q('.mx-el').textContent = M.fmtClock(f * dur()); q('.mx-rm').textContent = disp().remaining ? M.fmtRemain(f * dur(), dur()) : M.fmtClock(dur()); };
    tr.onpointerdown = e => { e.stopPropagation(); tr.setPointerCapture(e.pointerId); T.dragging = true; tr.classList.add('mx-drag'); hold(true); const f = at(e); upd(f); T.dragF = f; tr.onpointermove = ev => { const g = at(ev); upd(g); T.dragF = g; if (C.S.settings.previewSeek && Math.abs(g * dur() - v.currentTime) > 0.4) { try { v.fastSeek && C.S.settings.fastSeek ? v.fastSeek(g * dur()) : (v.currentTime = g * dur()); } catch (_) {} } }; };
    tr.onpointerup = tr.onpointercancel = e => { if (!T.dragging) return; tr.onpointermove = null; T.dragging = false; tr.classList.remove('mx-drag'); v.currentTime = (T.dragF != null ? T.dragF : at(e)) * dur(); hold(false); showControls(true); };
  }
  const hold = on => { clearTimeout(T.hideT); if (!on) scheduleHide(); };

  /* controls visibility */
  function showControls(sched) { if (T.locked) return; T.show = true; ['.mx-top', '.mx-bot'].forEach(s => q(s).classList.remove('mx-hide')); if (sched !== false) scheduleHide(); }
  function hideControls() { if (T.panel || T.dragging) return; T.show = false; ['.mx-top', '.mx-bot'].forEach(s => q(s).classList.add('mx-hide')); T.expanded = false; toolbar(); }
  function scheduleHide() { clearTimeout(T.hideT); if (v && !v.paused || true) T.hideT = setTimeout(() => { if (!v.paused) hideControls(); }, Math.max(1000, (disp().autoHide || 2) * 1000)); }
  function toggleControls() { if (T.locked) { const l = q('.mx-lockbtn'); l.classList.toggle('mx-hide'); clearTimeout(T.lockT); T.lockT = setTimeout(() => l.classList.add('mx-hide'), 2500); return; } T.show ? hideControls() : showControls(); }

  /* ───────── gestures ───────── */
  function bindGestures() {
    const sh = q('.mx-shield'); const ptrs = new Map(); let g = null, tapT = 0, lastTap = 0, lastX = 0;
    const W = () => R.clientWidth, H = () => R.clientHeight;
    sh.addEventListener('pointerdown', e => {
      sh.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2 && !T.locked && disp().gestures.videoZoom) { const [a, b] = [...ptrs.values()]; g = { mode: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), z0: T.zoom }; clearTimeout(g.lp); return; }
      g = { mode: 'wait', x: e.clientX, y: e.clientY, t: Date.now(), t0: v.currentTime, b0: T.bright, v0: T.vol, moved: false };
      if (!T.locked && disp().gestures.speedFF) g.lp = setTimeout(() => { if (g && g.mode === 'wait' && !g.moved) { g.mode = 'speed'; T.preSpeed = T.speed; T.longSpeed = true; v.playbackRate = 2; g.sp = 2; speedOverlay(2, true); haptic(); } }, 520);
    });
    sh.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (!g) return;
      if (g.mode === 'pinch' && ptrs.size === 2) { const [a, b] = [...ptrs.values()]; T.zoom = Math.max(0.5, Math.min(5, g.z0 * Math.hypot(a.x - b.x, a.y - b.y) / g.d0)); layout(); bigText(Math.round(T.zoom * 100) + '%'); return; }
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (g.mode === 'speed') { const f = Math.max(0, Math.min(1, 0.45 + dx / (W() * 0.7))); g.sp = M.speedFromFrac(f); v.playbackRate = g.sp; speedOverlay(g.sp, true); return; }
      if (g.mode === 'wait' && Math.hypot(dx, dy) > 12) { g.moved = true; clearTimeout(g.lp); if (T.locked) { g.mode = 'none'; return; } g.mode = Math.abs(dx) > Math.abs(dy) ? 'seek' : (g.x < W() / 2 ? 'bright' : 'vol'); if (g.mode === 'seek' && !disp().gestures.seek) g.mode = 'none'; if (g.mode === 'bright' && !disp().gestures.brightness) g.mode = 'none'; if (g.mode === 'vol' && !disp().gestures.volume) g.mode = 'none'; }
      if (g.mode === 'seek') { const d = dur(); const delta = Math.round(dx / W() * Math.min(d || 90, 120)); const target = Math.max(0, Math.min(d, g.t0 + delta)); g.target = target; const el = q('.mx-seekind'); el.hidden = false; el.innerHTML = (delta >= 0 ? '+' : '-') + M.fmtClock(Math.abs(delta)) + '<small>[' + M.fmtClock(target) + ']</small>'; q('.mx-track u').style.width = (target / d * 100) + '%'; q('.mx-track b').style.left = (target / d * 100) + '%'; }
      if (g.mode === 'bright') { T.bright = Math.max(5, Math.min(100, Math.round(g.b0 - dy / (H() * 0.6) * 100))); applyBright(); indicator('l', 'sun', T.bright); }
      if (g.mode === 'vol') { const max = C.S.settings.volBoost ? 200 : 100; T.vol = Math.max(0, Math.min(max, Math.round(g.v0 - dy / (H() * 0.6) * 100))); applyVol(); indicator('r', 'vol', T.vol); }
    });
    const end = e => {
      ptrs.delete(e.pointerId); if (!g) return; const gg = g;
      if (gg.mode === 'pinch') { if (ptrs.size < 2) g = null; return; }
      if (ptrs.size) return; g = null; clearTimeout(gg.lp);
      if (gg.mode === 'speed') { T.longSpeed = false; v.playbackRate = T.preSpeed; speedOverlay(0, false); return; }
      if (gg.mode === 'seek') { v.currentTime = gg.target; q('.mx-seekind').hidden = true; return; }
      if (gg.mode === 'bright') { setTimeout(() => { q('.mx-ind.l').hidden = true; }, 500); return; } if (gg.mode === 'vol') { setTimeout(() => { q('.mx-ind.r').hidden = true; }, 500); return; }
      if (gg.mode === 'wait' && Date.now() - gg.t < 380) {
        const now = Date.now(); const dbl = now - lastTap < 300 && Math.abs(e.clientX - lastX) < 60; lastTap = now; lastX = e.clientX; clearTimeout(tapT);
        if (dbl && !T.locked) { lastTap = 0; const x = e.clientX / W(); const gs = disp().gestures; if (x < 0.33 && gs.dtFF) seekBy(-disp().seekStep, 'l'); else if (x > 0.67 && gs.dtFF) seekBy(disp().seekStep, 'r'); else if (gs.dtPlay) togglePlay(); return; }
        tapT = setTimeout(() => { const ta = disp().touchAction; if (T.panel) return closePanel(); if (T.locked) return toggleControls(); if (ta === 'playpause') togglePlay(); else if (ta !== 'none') toggleControls(); }, 260);
      }
    };
    sh.addEventListener('pointerup', end); sh.addEventListener('pointercancel', end);
    bindTrack();
  }
  const haptic = () => { try { navigator.vibrate?.(8); } catch (_) {} };
  function seekBy(s, side) { v.currentTime = Math.max(0, Math.min(dur(), v.currentTime + s)); const el = q('.mx-seekind'); el.hidden = false; el.innerHTML = (s > 0 ? '+' : '-') + Math.abs(s) + 's'; el.style.top = '44%'; clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; el.style.top = ''; }, 600); }
  function indicator(side, icon, pct) { const el = q('.mx-ind.' + side); el.hidden = false; el.innerHTML = '<span>' + pct + '%</span><div class="mx-vbar"><i style="height:' + Math.min(100, pct / (icon === 'vol' && pct > 100 ? 2 : 1)) + '%"></i></div>' + pic(icon); }
  function applyBright() { q('.mx-bright').style.opacity = String(Math.min(0.9, (100 - T.bright) / 100)); }
  function applyVol() { v.volume = Math.min(1, T.vol / 100); if (nodes) nodes.boost.gain.value = T.vol > 100 ? T.vol / 100 : 1; v.muted = T.mute || T.vol === 0; }
  const togglePlay = () => { if (v.paused) { if (T.ended) { v.currentTime = 0; T.ended = false; } v.play(); } else v.pause(); syncPP(); showControls(); };
  function fade() { if (!nodes) return; const g = nodes.fade.gain, t = ac.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(0.02, t); g.linearRampToValueAtTime(1, t + 0.35); T.fadeStart = false; }

  /* ───────── audio engine ───────── */
  function ensureAudio() {
    if (ac) { if (ac.state === 'suspended') ac.resume().catch(() => {}); return !!nodes; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
    try {
      ac = new AC(); const src = ac.createMediaElementSource(v); const n = { src };
      n.boost = ac.createGain(); n.fade = ac.createGain(); n.split = ac.createChannelSplitter(2); n.merge = ac.createChannelMerger(2); n.m = { ll: ac.createGain(), lr: ac.createGain(), rl: ac.createGain(), rr: ac.createGain() };
      n.bass = ac.createBiquadFilter(); n.bass.type = 'lowshelf'; n.bass.frequency.value = 120; n.eq = M.EQ_BANDS.map(f => { const b = ac.createBiquadFilter(); b.type = 'peaking'; b.frequency.value = f; b.Q.value = 1.0; return b; });
      n.comp = ac.createDynamicsCompressor(); n.delay = ac.createDelay(5); n.dry = ac.createGain(); n.wet = ac.createGain(); n.conv = ac.createConvolver(); n.out = ac.createGain();
      src.connect(n.boost); n.boost.connect(n.fade); n.fade.connect(n.split); n.split.connect(n.m.ll, 0); n.split.connect(n.m.lr, 0); n.split.connect(n.m.rl, 1); n.split.connect(n.m.rr, 1); n.m.ll.connect(n.merge, 0, 0); n.m.lr.connect(n.merge, 0, 1); n.m.rl.connect(n.merge, 0, 0); n.m.rr.connect(n.merge, 0, 1);
      let last = n.merge; last.connect(n.bass); last = n.bass; n.eq.forEach(b => { last.connect(b); last = b; }); last.connect(n.comp); n.comp.connect(n.delay); n.delay.connect(n.dry); n.dry.connect(n.out); n.delay.connect(n.conv); n.conv.connect(n.wet); n.wet.connect(n.out); n.out.connect(ac.destination);
      nodes = n; applyAudio(); return true;
    } catch (_) { ac = null; nodes = null; return false; }
  }
  function impulse(sec) { const len = Math.floor(ac.sampleRate * sec), b = ac.createBuffer(2, len, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4); } return b; }
  function applyAudio() {
    if (!nodes) return; const e = C.S.eq, on = e.on && C.S.settings.audioEq; nodes.eq.forEach((b, i) => { b.gain.value = on ? e.gains[i] : 0; }); nodes.bass.gain.value = on ? e.bass / 100 * 14 : 0;
    const set = (a, b, c, d) => { nodes.m.ll.gain.value = a; nodes.m.lr.gain.value = b; nodes.m.rl.gain.value = c; nodes.m.rr.gain.value = d; }; const st = T.stereo === 'auto' ? 'stereo' : T.stereo;
    if (st === 'mono') set(.5, .5, .5, .5); else if (st === 'reverse') set(0, 1, 1, 0); else set(1, 0, 0, 1);
    if (T.night) { nodes.comp.threshold.value = -40; nodes.comp.ratio.value = 12; nodes.comp.knee.value = 20; } else { nodes.comp.threshold.value = 0; nodes.comp.ratio.value = 1; nodes.comp.knee.value = 0; }
    const rv = M.REVERBS.indexOf(e.reverb); if (rv > 0) { nodes.conv.buffer = impulse([0, .5, 1, 2.2, 3.2, 1.2][rv]); nodes.wet.gain.value = .35; nodes.dry.gain.value = .85; } else { nodes.wet.gain.value = 0; nodes.dry.gain.value = 1; }
    nodes.delay.delayTime.value = Math.max(0, T.sync); applyVol();
  }
  const saveEq = () => { C.save(); applyAudio(); };

  /* ───────── subtitles ───────── */
  function renderSubStyle() {
    if (!T.alive) return; const el = q('.mx-subs'); if (!el) return; const s = C.S.settings.sub; const st = q('.mx-pstage'); const fam = { Default: '', Serif: 'Georgia,serif', Monospace: 'ui-monospace,Menlo,monospace', Handwriting: '"Patrick Hand",cursive' }[s.font] || '';
    el.style.bottom = (s.bottom * 2 + (s.fit ? 0 : 0)) + 'px'; el.style.textAlign = s.align; el.style.fontSize = (s.size * s.scale / 100) + 'px'; el.style.fontWeight = s.bold ? '700' : '400'; el.style.fontFamily = fam; el.style.color = s.color;
    el.firstChild.style.background = s.bg || s.bgColorT ? (s.bgColor || '#00000099') : 'transparent'; el.style.textShadow = s.shadow ? '0 0 3px #000,0 0 3px #000,1px 1px 2px #000' : 'none';
    if (s.fit && v && v.style.height) { const h = parseFloat(v.style.height) * T.zoom; el.style.bottom = Math.max(8, (st.clientHeight - h) / 2 + s.bottom) + 'px'; }
  }
  function renderSub() { if (!T.alive) return; const el = q('.mx-subs'); if (!el) return; const c = subOn && cues.length ? M.cueAt(cues, (v.currentTime || 0) - T.subDelay) : null; const sp = el.firstChild; const t = c ? (C.S.settings.italicEffect && c.t.startsWith('/') ? c.t.slice(1) : c.t) : ''; if (sp.dataset.t !== t) { sp.dataset.t = t; sp.innerHTML = esc(t).replace(/&lt;(\/?)(i|b|u)&gt;/g, '<$1$2>'); sp.style.display = t ? 'inline-block' : 'none'; sp.style.fontStyle = C.S.settings.italicEffect && c && c.t.startsWith('/') ? 'italic' : ''; } }
  function loadSubFile(f) { f.text().then(t => { const c = M.parseSubtitles(t); if (!c.length) return toast('No subtitles found in that file'); subTracks.push({ name: f.name, cues: c }); cues = c; subName = f.name; subOn = true; renderSub(); toast('Subtitle loaded'); if (T.panel === 'sub') renderPanel(); }).catch(() => toast('Could not read that file')); }

  /* ───────── panels ───────── */
  const toast = (m, o) => C.toast(m, o);
  function openPanel(name, glass) { T.panel = name; const p = q('#mxPnl'); p.classList.toggle('mx-glass', !!glass); p.classList.toggle('mx-disp', name === 'display'); renderPanel(); requestAnimationFrame(() => p.classList.add('mx-show')); clearTimeout(T.hideT); }
  function closePanel() { T.panel = ''; q('#mxPnl').classList.remove('mx-show'); scheduleHide(); }
  const cbx = (on, label, attr) => '<button class="mx-cb' + (on ? ' mx-on' : '') + '" ' + attr + ' style="padding:12px 2px;width:100%"><i></i>' + label + '</button>';
  const GRID = [['audio', 'Audio Track', 'audio'], ['sub', 'Subtitle', 'sub'], ['queue', 'Playing Queue', 'queue'], ['aspect', 'Aspect Ratio', 'aspect'], ['display', 'Display Settings', 'display'], ['bookmark', 'Bookmark', 'bookmark'], ['cut', 'Cut', 'cut'], ['fav', 'Favourite', 'heart', 1], ['addpl', 'Add To Playlist', 'addpl', 1], ['info', 'Information', 'info'], ['share', 'Share', 'share'], ['tutorial', 'Tutorial', 'bulb'], ['more2', 'More', 'chev']];
  function renderPanel() {
    const p = q('#mxPnl'); const n = T.panel; let h = '';
    if (n === 'more') h = '<div class="mx-grid4">' + GRID.map(g => '<button class="mx-g' + (g[0] === 'fav' && C.favs().includes(cur.id) ? ' mx-on' : '') + '" data-g="' + g[0] + '"><i>' + pic(g[0] === 'fav' && C.favs().includes(cur.id) ? 'heartF' : g[2]) + (g[3] ? '<span class="mx-dot"></span>' : '') + '</i>' + g[1] + '</button>').join('') + '</div>';
    else if (n === 'more2') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>More</div>' + [['settings', 'Settings'], ['decoder', 'Select decoder'], ['stereo', 'Stereo mode'], ['sleep', 'Sleep timer'], ['loop', 'Loop mode']].map(x => '<button class="mx-radio" data-m2="' + x[0] + '" style="padding:15px 4px"><span>' + x[1] + '</span></button>').join('');
    else if (n === 'speed') h = '<div class="mx-sp2"><button class="mx-pm" data-sp="-">' + pic('minus') + '</button><div class="mx-sv" data-sp="edit"><span>' + M.fmtSpeed(T.speed) + '</span>' + pic('edit') + '</div><button class="mx-pm" data-sp="+">' + pic('plus') + '</button></div><div class="mx-sp3"><div class="mx-hs" data-hs="speed" style="margin-left:0"><i></i><u style="width:' + M.fracFromSpeed(T.speed) * 100 + '%"></u><b style="left:' + M.fracFromSpeed(T.speed) * 100 + '%"></b></div><button class="mx-ib" data-sp="reset" aria-label="Reset speed" style="width:36px;height:36px">' + pic('reset') + '</button></div><div class="mx-ticks"><span>0.25x</span><span>1.0x</span><span>2.0x</span><span>3.0x</span><span>4.0x</span></div>';
    else if (n === 'eq') { const e = C.S.eq; h = '<div class="mx-eq"><div class="mx-eh"><span>Equalizer</span><button class="mx-sw' + (e.on ? ' mx-on' : '') + '" data-eq="on" aria-label="Equalizer on/off" style="display:flex;align-items:center;gap:8px"></button></div><div class="mx-chips">' + M.EQ_PRESETS.map(p2 => '<button data-eq="preset" data-n="' + p2[0] + '" class="' + (M.matchPreset(e.gains) === p2[0] ? 'mx-on' : '') + '">' + p2[0] + '</button>').join('') + '</div><div class="mx-bands">' + M.EQ_BANDS.map((f, i) => '<div class="mx-band"><span data-gv="' + i + '">' + (e.gains[i] > 0 ? '+' : '') + e.gains[i] + ' dB</span><div class="mx-vs" data-band="' + i + '"><i></i><u></u><b></b></div><span>' + f + ' Hz</span></div>').join('') + '</div><div class="mx-rowl"><span>Reverb</span><select class="mx-sel" data-eq="reverb">' + M.REVERBS.map(r => '<option' + (e.reverb === r ? ' selected' : '') + '>' + r + '</option>').join('') + '</select></div><div class="mx-rowl"><span>Bass Boost</span><div class="mx-hs" data-hs="bass"><i></i><u></u><b></b></div><span data-bv style="min-width:38px;text-align:right">' + e.bass + '%</span></div></div>'; }
    else if (n === 'audio') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Audio Track</div><button class="mx-radio mx-on" data-at="0"><i></i><span>Audio track #1</span></button><button class="mx-radio' + (T.trackDisabled ? ' mx-on' : '') + '" data-at="off"><i></i><span>Disable</span></button><div class="mx-hr"></div>' + cbx(C.S.settings.swAudio, 'Use SW audio decoder', 'data-sw') + '<div class="mx-hr"></div><button class="mx-radio" data-au="open" style="padding:15px 4px"><span>Open</span></button><button class="mx-radio" data-au="stereo" style="padding:15px 4px"><span>Stereo mode</span></button><div class="mx-radio" style="padding:12px 4px;justify-content:space-between"><span>Synchronization</span><span style="display:flex;align-items:center;gap:12px"><button class="mx-pm mx-ib" data-au="s-" style="background:#2a2a2d;width:34px;height:34px">' + pic('minus') + '</button><span style="background:#1c1c1e;padding:8px 22px;border-radius:6px">' + T.sync.toFixed(2) + 's</span><button class="mx-pm mx-ib" data-au="s+" style="background:#2a2a2d;width:34px;height:34px">' + pic('plus') + '</button></span></div>' + cbx(true, 'AV sync', 'data-avs');
    else if (n === 'stereo') h = '<div class="mx-pt"><button data-pa="audio">' + pic('back') + '</button>Stereo mode</div>' + M.STEREO.map(s => '<button class="mx-radio' + (T.stereo === s.id ? ' mx-on' : '') + '" data-st="' + s.id + '" style="padding:15px 4px"><i></i><span>' + s.label + '</span></button>').join('');
    else if (n === 'sub') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Subtitle</div><button class="mx-radio' + (!subOn ? ' mx-on' : '') + '" data-sb="off"><i></i><span>Disable</span></button>' + subTracks.map((t, i) => '<button class="mx-radio' + (subOn && t.name === subName ? ' mx-on' : '') + '" data-sb="t' + i + '"><i></i><span>' + esc(t.name) + '</span></button>').join('') + '<div class="mx-hr"></div><button class="mx-radio" data-sb="open" style="padding:15px 4px"><span>Open</span></button><button class="mx-radio" data-sb="custom" style="padding:15px 4px"><span>Subtitles Customization</span></button><div class="mx-radio" style="padding:12px 4px;justify-content:space-between"><span>Delay</span><span style="display:flex;align-items:center;gap:12px"><button class="mx-ib" data-sb="d-" style="background:#2a2a2d;width:34px;height:34px">' + pic('minus') + '</button><span style="background:#1c1c1e;padding:8px 18px;border-radius:6px">' + T.subDelay.toFixed(1) + 's</span><button class="mx-ib" data-sb="d+" style="background:#2a2a2d;width:34px;height:34px">' + pic('plus') + '</button></span></div>';
    else if (n === 'queue') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Playing Queue</div>' + list.map((i, k) => '<button class="mx-radio' + (k === idx ? ' mx-on' : '') + '" data-q="' + k + '" style="padding:12px 4px"><span style="flex:1;word-break:break-all">' + esc(M.stripExt(i.name)) + '</span><span style="color:#9b9ea3;font-size:13px">' + M.fmtClock(i.duration) + '</span></button>').join('');
    else if (n === 'aspect') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Aspect Ratio</div>' + [['fit', 'Fit to screen'], ['stretch', 'Stretch'], ['crop', 'Crop'], ['original', '100%'], ['16:9', '16:9'], ['4:3', '4:3']].map(a => '<button class="mx-radio' + (T.aspect === a[0] ? ' mx-on' : '') + '" data-as="' + a[0] + '" style="padding:15px 4px"><i></i><span>' + a[1] + '</span></button>').join('');
    else if (n === 'bookmark') { const bm = C.bookmarks(cur.id); h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Bookmark</div><button class="mx-btn" data-bm="add" style="margin:0 0 10px">Add bookmark at ' + M.fmtClock(v.currentTime) + '</button>' + (bm.length ? bm.map((t, k) => '<div class="mx-radio" style="padding:8px 4px"><button data-bm="go" data-k="' + k + '" style="flex:1;text-align:left;padding:8px 0">' + M.fmtClock(t) + '</button><button class="mx-ib" data-bm="del" data-k="' + k + '" aria-label="Delete bookmark" style="width:36px;height:36px">' + pic('x') + '</button></div>').join('') : '<p style="color:#9b9ea3;font-size:14px;padding:6px 2px">No bookmarks yet.</p>'); }
    else if (n === 'cut') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Cut</div><p style="color:#c8cad0;font-size:13.5px;line-height:1.5;margin-bottom:12px">Pick a start and an end, then save the part as a new clip in your library. Saving plays the part once in real time.</p><div class="mx-dl"><span>Start</span><span>' + M.fmtClock(T.cutA || 0) + '</span><button class="mx-btn mx-ghost" data-cu="a" style="margin:0 0 0 auto;padding:8px 16px">Set here</button></div><div class="mx-dl"><span>End</span><span>' + M.fmtClock(T.cutB == null ? dur() : T.cutB) + '</span><button class="mx-btn mx-ghost" data-cu="b" style="margin:0 0 0 auto;padding:8px 16px">Set here</button></div><button class="mx-btn" data-cu="save" style="margin:10px 0 0">Save clip</button>';
    else if (n === 'info') { const mb = { mp4: 'MPEG-4', m4v: 'MPEG-4', mov: 'QuickTime', mkv: 'Matroska', webm: 'WebM', avi: 'AVI', '3gp': '3GPP', ogv: 'Ogg', mp3: 'MP3', m4a: 'MPEG-4 Audio', wav: 'WAV', flac: 'FLAC', ogg: 'Ogg', aac: 'AAC', opus: 'Opus' }[M.ext(cur.name)] || M.ext(cur.name).toUpperCase(); h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Information</div><dl class="mx-info"><h4>File</h4><dt>File</dt><dd>' + esc(cur.name) + '</dd><dt>Location</dt><dd>/storage/emulated/0/' + esc(cur.folder) + '</dd><dt>Size</dt><dd>' + M.fmtSizeLong(cur.size) + '</dd><dt>Date</dt><dd>' + M.fmtDate(cur.mtime) + '</dd><h4>Media</h4><dt>Description</dt><dd>' + esc(cur.kind === 'audio' ? 'Audio' : 'Video') + '</dd><dt>Format</dt><dd>' + esc(mb) + '</dd>' + (cur.w ? '<dt>Resolution</dt><dd>' + cur.w + ' x ' + cur.h + '</dd>' : '') + '<dt>Duration</dt><dd>' + M.fmtClock(cur.duration) + '</dd>' + (C.S.settings.debugInfo ? '<dt>Decoder</dt><dd>' + esc((C.S.settings.decoder || 'hw').toUpperCase()) + '</dd><dt>MIME type</dt><dd>' + esc(cur.type || 'unknown') + '</dd>' : '') + '</dl>'; }
    else if (n === 'tutorial') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Tutorial</div><dl class="mx-info" style="line-height:1.5"><dt>Seek</dt><dd>Swipe left or right.</dd><dt>Brightness / Volume</dt><dd>Swipe up or down on the left / right half.</dd><dt>Play / Pause</dt><dd>Double-tap the middle. Double-tap the sides to skip ' + disp().seekStep + 's.</dd><dt>Zoom</dt><dd>Pinch with two fingers.</dd><dt>Speed</dt><dd>Hold anywhere, then slide left or right.</dd><dt>Lock</dt><dd>Tap the padlock to ignore touches.</dd></dl>';
    else if (n === 'display') { const TABS = [['style', 'Style'], ['screen', 'Screen'], ['controls', 'Controls'], ['nav', 'Navigation']]; T.dtab = T.dtab || 'style'; h = '<div class="mx-dtabs">' + TABS.map(t => '<button data-dt="' + t[0] + '" class="' + (T.dtab === t[0] ? 'mx-on' : '') + '">' + t[1] + '</button>').join('') + '</div><div id="mxDispBody">' + C.displayHtml(T.dtab) + '</div>'; }
    else if (n === 'sleep') h = '<div class="mx-pt"><button data-pa="back">' + pic('back') + '</button>Sleep Timer</div>' + M.SLEEP_OPTIONS.map(o => '<button class="mx-radio' + ((o.id === T.sleep) ? ' mx-on' : '') + '" data-sl="' + o.id + '" style="padding:14px 4px"><i></i><span>' + o.label + '</span></button>').join('');
    p.innerHTML = h; p.scrollTop = p.scrollTop; bindPanel(p, n);
  }
  function bindPanel(p, n) {
    if (n === 'speed') bindHS(p.querySelector('[data-hs="speed"]'), f => { setSpeed(M.speedFromFrac(f)); });
    if (n === 'eq') { p.querySelectorAll('[data-band]').forEach(b => { const i = +b.dataset.band; const paint = () => { const g = C.S.eq.gains[i]; const f = (12 - g) / 24; b.querySelector('b').style.top = f * 100 + '%'; const u = b.querySelector('u'); u.style.top = Math.min(f, .5) * 100 + '%'; u.style.height = Math.abs(f - .5) * 100 + '%'; p.querySelector('[data-gv="' + i + '"]').textContent = (g > 0 ? '+' : '') + g + ' dB'; }; paint(); const mv = e => { const r = b.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)); C.S.eq.gains[i] = Math.round(12 - f * 24); C.S.eq.preset = ''; paint(); applyAudio(); C.save(); p.querySelectorAll('[data-n]').forEach(c => c.classList.toggle('mx-on', M.matchPreset(C.S.eq.gains) === c.dataset.n)); }; b.onpointerdown = e => { b.setPointerCapture(e.pointerId); mv(e); b.onpointermove = mv; }; b.onpointerup = () => { b.onpointermove = null; }; });
      const hs = p.querySelector('[data-hs="bass"]'); bindHS(hs, f => { C.S.eq.bass = Math.round(f * 100); p.querySelector('[data-bv]').textContent = C.S.eq.bass + '%'; saveEq(); }, C.S.eq.bass / 100); }
    if (n === 'display') { const body = p.querySelector('#mxDispBody'); const again = () => { body.innerHTML = C.displayHtml(T.dtab); C.bindDisplay(body, T.dtab, again); }; C.bindDisplay(body, T.dtab, again); }
  }
  function bindHS(h, cb, init) { if (!h) return; const u = h.querySelector('u'), b = h.querySelector('b'); const paint = f => { u.style.width = f * 100 + '%'; b.style.left = f * 100 + '%'; }; if (init != null) paint(init); const mv = e => { const r = h.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); paint(f); cb(f); }; h.onpointerdown = e => { h.setPointerCapture(e.pointerId); mv(e); h.onpointermove = mv; }; h.onpointerup = () => { h.onpointermove = null; }; }
  function bindPanelClicks() {
    const p = q('#mxPnl');
    p.addEventListener('click', e => {
      const t = e.target; const gb = k => t.closest('[' + k + ']');
      if (gb('data-pa')) { const k = gb('data-pa').dataset.pa; if (k === 'back') { T.panel = 'more'; renderPanel(); } else { T.panel = k; renderPanel(); } return; }
      if (gb('data-g')) { const k = gb('data-g').dataset.g; return gridAction(k); }
      if (gb('data-m2')) { const k = gb('data-m2').dataset.m2; if (k === 'settings') { closePanel(); window.ShytphoneMxPro.openSettings(); } if (k === 'decoder') decoderDialog(); if (k === 'stereo') { T.panel = 'stereo'; renderPanel(); } if (k === 'sleep') { T.panel = 'sleep'; renderPanel(); } if (k === 'loop') { cycleLoop(); } return; }
      if (gb('data-sp')) { const k = gb('data-sp').dataset.sp; if (k === '-') setSpeed(T.speed - 0.05); if (k === '+') setSpeed(T.speed + 0.05); if (k === 'reset') setSpeed(1); if (k === 'edit') C.inputDialog('Playback speed', T.speed, val => { const n = parseFloat(val); if (!(n >= 0.25 && n <= 4)) { toast('Enter a speed from 0.25 to 4.0'); return false; } setSpeed(n); }, { type: 'number' }); return; }
      if (gb('data-eq')) { const k = gb('data-eq').dataset.eq; if (k === 'on') { C.S.eq.on = !C.S.eq.on; saveEq(); renderPanel(); } if (k === 'preset') { const nm = gb('data-eq').dataset.n; C.S.eq.preset = nm; C.S.eq.gains = M.presetGains(nm); saveEq(); renderPanel(); } return; }
      if (gb('data-at')) { const k = gb('data-at').dataset.at; T.trackDisabled = k === 'off'; v.muted = T.trackDisabled || T.mute; renderPanel(); return; }
      if (gb('data-sw')) { C.S.settings.swAudio = !C.S.settings.swAudio; C.save(); renderPanel(); return; }
      if (gb('data-au')) { const k = gb('data-au').dataset.au; if (k === 'open') C.pick('audio/*,.mka,.mp3,.aac', false, false, f => toast('External audio tracks are not supported in this build')); if (k === 'stereo') { T.panel = 'stereo'; renderPanel(); } if (k === 's-') { T.sync = Math.max(0, Math.round((T.sync - 0.05) * 100) / 100); applyAudio(); renderPanel(); } if (k === 's+') { ensureAudio(); T.sync = Math.min(5, Math.round((T.sync + 0.05) * 100) / 100); applyAudio(); renderPanel(); } return; }
      if (gb('data-st')) { T.stereo = gb('data-st').dataset.st; ensureAudio(); applyAudio(); renderPanel(); return; }
      if (gb('data-sb')) { const k = gb('data-sb').dataset.sb; if (k === 'off') { subOn = false; renderSub(); } else if (k === 'open') C.pick('.srt,.vtt,.ass,.ssa,.sub,text/*', false, false, f => loadSubFile(f[0])); else if (k === 'custom') { C.openSubPage(); closePanel(); return; } else if (k === 'd-' || k === 'd+') { T.subDelay = Math.round((T.subDelay + (k === 'd+' ? 0.5 : -0.5)) * 10) / 10; C.hist(cur.id).subDelay = T.subDelay; C.save(); } else { const tk = subTracks[+k.slice(1)]; if (tk) { cues = tk.cues; subName = tk.name; subOn = true; } } renderSub(); renderPanel(); return; }
      if (gb('data-q')) { load(+gb('data-q').dataset.q, {}); closePanel(); return; }
      if (gb('data-as')) { setAspect(gb('data-as').dataset.as); renderPanel(); return; }
      if (gb('data-bm')) { const k = gb('data-bm').dataset.bm; const bm = C.bookmarks(cur.id); if (k === 'add') { bm.push(Math.floor(v.currentTime)); bm.sort((a, b) => a - b); C.save(); toast('Bookmark added'); } if (k === 'go') { v.currentTime = bm[+gb('data-bm').dataset.k]; closePanel(); return; } if (k === 'del') { bm.splice(+gb('data-bm').dataset.k, 1); C.save(); } renderPanel(); return; }
      if (gb('data-cu')) { const k = gb('data-cu').dataset.cu; if (k === 'a') T.cutA = v.currentTime; if (k === 'b') T.cutB = v.currentTime; if (k === 'save') return saveClip(); renderPanel(); return; }
      if (gb('data-dt')) { T.dtab = gb('data-dt').dataset.dt; renderPanel(); return; }
      if (gb('data-sl')) { setSleep(+gb('data-sl').dataset.sl); renderPanel(); return; }
    });
    p.addEventListener('change', e => { const s = e.target.closest('[data-eq="reverb"]'); if (s) { C.S.eq.reverb = s.value; saveEq(); } });
  }
  function gridAction(k) {
    if (k === 'fav') { C.toggleFav(cur.id); renderPanel(); return toast(C.favs().includes(cur.id) ? 'Added to favourites' : 'Removed from favourites'); }
    if (k === 'addpl') { closePanel(); return C.addToPlaylist([cur]); }
    if (k === 'share') return shareCur();
    if (k === 'more2' || ['audio', 'sub', 'queue', 'aspect', 'display', 'bookmark', 'cut', 'info', 'tutorial'].includes(k)) { T.panel = k === 'more2' ? 'more2' : k; q('#mxPnl').classList.toggle('mx-glass', k !== 'display'); q('#mxPnl').classList.toggle('mx-disp', k === 'display'); renderPanel(); }
  }
  async function shareCur() { try { const f = new File([cur.blob], cur.name, { type: cur.type || 'video/mp4' }); if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f] }); return; } } catch (e) { if (e?.name === 'AbortError') return; } toast('Sharing is not available here'); }
  function decoderDialog() { C.radioDialog('Select decoder', [{ v: 'hw', l: 'HW decoder' }, { v: 'hwp', l: 'HW+ decoder' }, { v: 'sw', l: 'SW decoder' }], C.S.settings.decoder, val => { C.S.settings.decoder = val; C.save(); q('.mx-hw').textContent = { hw: 'HW', hwp: 'HW+', sw: 'SW' }[val]; }); }
  function cycleLoop() { T.loop = T.loop === 'off' ? 'all' : T.loop === 'all' ? 'one' : 'off'; v.loop = T.loop === 'one'; toolbar(); toast('Loop: ' + { off: 'Off', all: 'All', one: 'One' }[T.loop]); }
  function setSleep(m) { clearTimeout(T.sleepT); T.sleep = m; T.sleepEnd = m === -1; if (m > 0) { T.sleepT = setTimeout(() => { v.pause(); T.sleep = 0; toast('Sleep timer: playback paused'); syncPP(); toolbar(); }, m * 60000); } toast(m === 0 ? 'Sleep timer off' : m === -1 ? 'Playback will stop at the end of this video' : 'Playback will pause in ' + m + ' minutes'); toolbar(); }
  async function saveClip() {
    if (typeof MediaRecorder === 'undefined' || !v.captureStream) return toast('Clipping is not supported on this device'); const a = T.cutA || 0, b = T.cutB == null ? dur() : T.cutB; if (b - a < 0.5) return toast('Pick a longer clip'); closePanel(); toast('Recording clip… ' + M.fmtClock(b - a), { ms: 4000 });
    const wasMuted = v.muted; const stream = v.captureStream(); const chunks = []; const mr = new MediaRecorder(stream); mr.ondataavailable = e => e.data.size && chunks.push(e.data);
    const done = new Promise(res => { mr.onstop = res; }); v.currentTime = a; await new Promise(r => setTimeout(r, 200)); mr.start(); v.play(); const iv = setInterval(() => { if (v.currentTime >= b || v.ended) { clearInterval(iv); v.pause(); mr.stop(); } }, 100); await done; v.muted = wasMuted;
    const blob = new Blob(chunks, { type: mr.mimeType || 'video/webm' }); const f = new File([blob], M.stripExt(cur.name) + '_clip.webm', { type: blob.type, lastModified: Date.now() }); const rec = { id: M.uid('m'), name: f.name, folder: cur.folder, size: f.size, mtime: Date.now(), added: Date.now(), type: f.type, blob: f, kind: 'video', duration: b - a, w: cur.w, h: cur.h, thumb: cur.thumb }; await C.addItem(rec); toast('Clip saved to ' + cur.folder);
  }

  /* ───────── buttons ───────── */
  function bindButtons() {
    R.addEventListener('click', e => {
      const t = e.target; const p = t.closest('[data-p]'), tb = t.closest('[data-t]');
      if (p) { const k = p.dataset.p; showControls(); if (k === 'back') return P.back(); if (k === 'pp') return togglePlay(); if (k === 'next') return next(); if (k === 'prev') return prev(); if (k === 'ar') return cycleAspect(); if (k === 'pip') return pip(); if (k === 'more') return openPanel('more', true); if (k === 'decoder') return decoderDialog(); if (k === 'lock') return lock(true); if (k === 'unlock') return lock(false); if (k === 'rx') return hideResume(); if (k === 'startover') { v.currentTime = 0; hideResume(); } return; }
      if (tb) { showControls(); const k = tb.dataset.t; if (k === 'speed') return openPanel('speed'); if (k === 'shot') return screenshot(); if (k === 'head') { T.audioOnly = !T.audioOnly; T.bg = T.audioOnly; q('.mx-bgart').hidden = !(T.audioOnly || cur.kind === 'audio'); v.style.visibility = T.audioOnly || cur.kind === 'audio' ? 'hidden' : 'visible'; toolbar(); return toast(T.bg ? 'Background play on' : 'Background play off'); } if (k === 'rot') return rotate(); if (k === 'eq') { ensureAudio(); return openPanel('eq', true); } if (k === 'expand') { T.expanded = true; toolbar(); return; } if (k === 'collapse') { T.expanded = false; toolbar(); return; }
        if (k === 'night') { ensureAudio(); T.night = !T.night; applyAudio(); toolbar(); return toast('Night mode ' + (T.night ? 'on' : 'off')); } if (k === 'customise') return customise(); if (k === 'shuffle') { T.shuffle = !T.shuffle; toolbar(); return toast('Shuffle ' + (T.shuffle ? 'on' : 'off')); } if (k === 'loop') return cycleLoop(); if (k === 'mute') { T.mute = !T.mute; applyVol(); toolbar(); return; } if (k === 'sleep') return openPanel('sleep'); if (k === 'abRepeat') return abTap(); if (k === 'mirror') { T.mirror = !T.mirror; layout(); toolbar(); return; } if (k === 'vflip') { T.vflip = !T.vflip; layout(); toolbar(); return; } }
    });
    bindPanelClicks();
    R.addEventListener('pointerdown', e => { if (T.panel && !e.target.closest('#mxPnl') && !e.target.closest('.mx-top') ) { if (T.panel === 'display') return; } }, true);
  }
  function customise() { const sc = disp().shortcuts; C.openCard('<h3 style="margin-bottom:6px">Customise Items</h3><div class="mx-cbody">' + M.SHORTCUTS.filter(s => s[0] !== 'customise').map(s => '<button class="mx-cb' + (sc[s[0]] !== false ? ' mx-on' : '') + '" data-sc="' + s[0] + '" style="padding:12px 4px;width:100%"><i></i>' + s[1] + '</button>').join('') + '</div>', { onclick: e => { const b = e.target.closest('[data-sc]'); if (b) { sc[b.dataset.sc] = !(sc[b.dataset.sc] !== false); b.classList.toggle('mx-on', sc[b.dataset.sc]); } }, ok: () => { C.save(); toolbar(); } }); }
  function abTap() { const t = v.currentTime; const n = M.abStep(T.ab, t); T.ab = n; abBadge(); toast(!n ? 'A-B repeat cleared' : n.b == null ? 'A set at ' + M.fmtClock(n.a) : 'Repeating ' + M.fmtClock(n.a) + ' to ' + M.fmtClock(n.b)); toolbar(); }
  function abBadge() { const el = q('.mx-ab'); if (!el) return; if (!T.ab) { el.hidden = true; return; } el.hidden = false; el.textContent = 'A-B ' + M.fmtClock(T.ab.a) + (T.ab.b != null ? ' \u2192 ' + M.fmtClock(T.ab.b) : ' \u2192 ?'); }
  function lock(on) { T.locked = on; if (on) { hideControls(); q('.mx-lockbtn').classList.remove('mx-hide'); clearTimeout(T.lockT); T.lockT = setTimeout(() => q('.mx-lockbtn').classList.add('mx-hide'), 2500); q('.mx-lockbtn').innerHTML = pic('locked'); } else { q('.mx-lockbtn').classList.add('mx-hide'); showControls(); } }
  function pip() { if (!doc0.pictureInPictureEnabled || !v.requestPictureInPicture) return toast('Picture-in-Picture is not available here'); (doc0.pictureInPictureElement ? doc0.exitPictureInPicture() : v.requestPictureInPicture()).catch(() => toast('Picture-in-Picture is not available here')); }
  function screenshot() {
    try { const c = doc0.createElement('canvas'); c.width = v.videoWidth || 640; c.height = v.videoHeight || 360; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob(b => { if (!b) return toast('Could not take a screenshot'); const a = doc0.createElement('a'); a.href = URL.createObjectURL(b); a.download = M.stripExt(cur.name) + '_' + M.fmtClock(v.currentTime).replace(':', '-') + '.png'; doc0.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); toast('Screenshot download requested', { icon: true, ms: 3000 }); }, 'image/png'); } catch (_) { toast('Could not take a screenshot'); }
  }
  function rotate() {
    T.land = !T.land; const o = screen.orientation; if (o && o.lock) { o.lock(T.land ? 'landscape' : 'portrait').catch(() => fallbackRotate()); setTimeout(layout, 300); } else fallbackRotate();
  }
  function fallbackRotate() { const P0 = R.parentElement; const w = P0.clientWidth, h = P0.clientHeight; if (T.land) { R.style.cssText = 'width:' + h + 'px;height:' + w + 'px;left:' + (w - h) / 2 + 'px;top:' + (h - w) / 2 + 'px;right:auto;bottom:auto;transform:rotate(90deg);inset:auto'; } else R.style.cssText = ''; T.rotFallback = T.land; setTimeout(layout, 50); }
  function showResume() { const r = q('.mx-resume'); r.hidden = false; clearTimeout(T.resT); T.resT = setTimeout(hideResume, 6000); }
  function hideResume() { const r = q('.mx-resume'); if (r) r.hidden = true; }

  /* ───────── lifecycle ───────── */
  function open(ctx, items, index, o) {
    if (T.alive && R && ctx.root === R && v) { /* reopen/replace within an existing session */ }
    C = ctx; R = ctx.root; list = items.slice(); T.alive = true; T.panel = ''; T.locked = false; T.expanded = false; T.zoom = 1; T.panX = T.panY = 0; T.mirror = T.vflip = false; T.aspect = 'original'; T.bg = false; T.audioOnly = false; T.loop = 'off'; T.shuffle = false; T.mute = false; T.night = false; T.sync = 0; T.stereo = 'stereo'; T.bright = 100; T.vol = 100; T.ab = null; T.cutA = 0; T.cutB = null;
    if (ac) { try { ac.close(); } catch (_) {} ac = null; nodes = null; }
    build(); q('.mx-hw').textContent = { hw: 'HW', hwp: 'HW+', sw: 'SW' }[C.S.settings.decoder] || 'HW'; applyBright(); showControls(); renderSubStyle(); window.addEventListener('resize', layout); doc0.addEventListener('visibilitychange', onVis);
    if (C.S.settings.keepOn || disp().keepOn) wake(); ensureAudio(); load(index, { resume: o.resume !== false });
    T.subDelay = 0; syncPP(); q('.mx-pp').innerHTML = pic('pause');
  }
  let wl = null; async function wake() { try { wl = await navigator.wakeLock?.request('screen'); } catch (_) {} }
  function onVis() { if (!doc0.hidden || !T.alive) return; }
  function flush() { if (cur && v) { const h = C.hist(cur.id); if (v.currentTime > 0) { h.pos = v.currentTime; h.last = Date.now(); C.save(); } } }
  function teardown(keep) { if (!keep) window.__MusicPro?.releaseExternalSession?.(session); flush(); clearTimeout(T.hideT); clearTimeout(T.sleepT); window.removeEventListener('resize', layout); try { wl?.release(); } catch (_) {} wl = null; if (!keep) { try { v.pause(); v.removeAttribute('src'); v.load(); } catch (_) {} if (ac) { try { ac.close(); } catch (_) {} ac = null; nodes = null; } T.alive = false; cur = null; R.style.cssText = ''; try { screen.orientation?.unlock?.(); } catch (_) {} } }
  function exit() { const keepBg = T.bg && v && !v.paused; if (T.panel) { closePanel(); } teardown(keepBg); if (!keepBg && R) R.innerHTML = ''; C.exit(); if (keepBg) setTimeout(() => window.dispatchEvent(new Event('mxpro-mini')), 0); }
  let lastBack = 0;
  const P = {
    open, flush, info(item) { const save = cur; cur = item; /* standalone info page */ C.openCard('<h3 style="margin-bottom:6px">Information</h3><div class="mx-cbody"><dl class="mx-info"><dt>File</dt><dd>' + esc(item.name) + '</dd><dt>Imported folder</dt><dd>' + esc(item.folder) + '</dd><dt>Size</dt><dd>' + M.fmtSizeLong(item.size) + '</dd><dt>Date</dt><dd>' + M.fmtDate(item.mtime) + '</dd>' + (item.w ? '<dt>Resolution</dt><dd>' + item.w + ' x ' + item.h + '</dd>' : '') + '<dt>Duration</dt><dd>' + M.fmtClock(item.duration) + '</dd></dl></div>', { cancel: false, okLabel: 'Close' }); cur = save; },
    back() {
      if (!T.alive || !R) return false; if (T.panel) { if (T.panel === 'stereo') { T.panel = 'audio'; renderPanel(); } else if (['audio', 'sub', 'queue', 'aspect', 'bookmark', 'cut', 'info', 'more2', 'tutorial', 'sleep'].includes(T.panel)) { T.panel = 'more'; q('#mxPnl').classList.add('mx-glass'); renderPanel(); } else closePanel(); return true; }
      if (T.locked) { toggleControls(); return true; } if (disp().showAtStart === 'never') return false;
      if (C.S.settings.doubleBack) { const now = Date.now(); if (now - lastBack > 1800) { lastBack = now; toast('Press back again to exit'); return true; } }
      exit(); return true;
    },
    close() { if (T.alive) { teardown(false); if (R) R.innerHTML = ''; } }, applyDisplay() { if (!T.alive || !R) return; toolbar(); renderSubStyle(); updateSeek(); renderSub(); },
    mini() { if (!T.alive || !cur || !T.bg || !R || !R.classList.contains('mx-off')) return ''; return '<div class="mx-mini"><span data-mini="open">' + esc(M.stripExt(cur.name)) + '</span><button class="mx-ib" data-mini="pp" aria-label="Play or pause"><svg viewBox="0 0 24 24">' + (v.paused ? PI.playb : PI.pause) + '</svg></button><button class="mx-ib" data-mini="close" aria-label="Close"><svg viewBox="0 0 24 24" style="fill:none;stroke:#fff;stroke-width:2">' + PI.x + '</svg></button></div>'; },
    miniAction(a) { if (!T.alive) return; if (a === 'pp') { v.paused ? v.play() : v.pause(); window.dispatchEvent(new Event('mxpro-mini')); } if (a === 'close') { teardown(false); R.innerHTML = ''; window.dispatchEvent(new Event('mxpro-mini')); } if (a === 'open') { C.reopen && C.reopen(); const root = R; root.classList.remove('mx-off'); window.ShytphoneMxPro._state().screen = 'player'; ['mxHome', 'mxBrowse'].forEach(id => document.getElementById(id)?.classList.add('mx-off')); showControls(); } },
    _t: () => T, _v: () => v
  };
  window.addEventListener('mxpro-mini', () => { const s = window.ShytphoneMxPro?._state?.(); if (s && (s.screen === 'home' || s.screen === 'browse')) { const el = document.getElementById(s.screen === 'home' ? 'mxHome' : 'mxBrowse'); if (!el) return; el.querySelector('.mx-mini')?.remove(); const h = P.mini(); if (h) el.insertAdjacentHTML('beforeend', h); } });
  window.MxProPlayer = P;
})();
