/* BLUE — jelly mascot renderer, eye-expression system and animation presets.
 *
 * Independent from Rumi's art (companion-art.js / rumi-wardrobe-art.js): it shares no
 * artwork, no expression names and no animation code with her. The Kotlin renderer in
 * android/.../blue/ implements the same model (same expression ids, same eye geometry,
 * same spring constants) for the floating overlay; tests/blue-mascot.test.js keeps the two
 * expression libraries in lock-step.
 *
 * Public API (window.BlueArt):
 *   EXPRESSIONS / expressionIds()      the expression library
 *   resolve(rumiExpr, prop, pose)      maps the shared companion vocabulary to a BLUE expression
 *   PRESETS / presetIds()              animation presets
 *   svg(opts)                          static snapshot (string) — avatars, previews, tests
 *   mount(el, opts) -> controller      live, spring-animated jelly
 */
(() => {
  'use strict';
  if (window.BlueArt) return;

  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const f = n => (Math.round(n * 100) / 100).toString();

  /* ------------------------------------------------------ expression library */
  const EYE_FIELDS = ['open', 'width', 'tilt', 'lidDrop', 'lidSlant', 'squint', 'shine', 'dy'];
  const eye = o => Object.assign({ open: 1, width: 1, tilt: -9, lidDrop: 0, lidSlant: 0, squint: 0, shine: 1, dy: 0 }, o);
  // One line per expression: it is parsed by tests/blue-mascot.test.js against BlueExpressions.kt.
  const X = (id, label, emoji, o) => Object.freeze(Object.assign({
    id, label, emoji, left: eye({}), right: eye({}), color: '#7C9CD6', blush: 0, bodyTilt: 0, squash: 0,
    energy: 1, wobble: 0.3, gaze: 'wander', blink: 3.4, fx: 'none', chew: 0
  }, o));
  const EXPRESSIONS = [
    X('idle', 'Normal', '🙂', { color: '#7C9CD6' }),
    X('confused', 'Confused / lost', '😵‍💫', { left: eye({ open: 1.1, width: 1.05, tilt: -15, dy: -0.03 }), right: eye({ open: 0.66, width: 0.95, tilt: -2, lidDrop: 0.12, lidSlant: -0.3 }), color: '#8FA3C9', bodyTilt: -7, energy: 0.8, wobble: 0.5, gaze: 'scan', blink: 2.4, fx: 'question' }),
    X('curious', 'Curious', '🧐', { left: eye({ open: 1.14, width: 1.1, shine: 1.3 }), right: eye({ open: 1.0, tilt: -9, shine: 1.1 }), color: '#6FB1E8', bodyTilt: 8, energy: 1.2, gaze: 'inspect', blink: 3.8 }),
    X('nervous', 'Nervous', '😰', { left: eye({ open: 1.06, width: 0.86, tilt: -4, lidDrop: 0.08, lidSlant: -0.3, shine: 0.8 }), right: eye({ open: 1.06, width: 0.86, tilt: 4, lidDrop: 0.08, lidSlant: -0.3, shine: 0.8 }), color: '#B8C3D8', squash: 0.05, energy: 0.6, wobble: 1.7, gaze: 'dart', blink: 1.3, fx: 'sweat' }),
    X('surprised', 'Surprised', '😮', { left: eye({ open: 1.26, width: 1.2, tilt: -3, shine: 1.4 }), right: eye({ open: 1.26, width: 1.2, tilt: 3, shine: 1.4 }), color: '#8EC8F5', squash: -0.08, energy: 1.1, wobble: 0.8, gaze: 'forward', blink: 0, fx: 'exclaim' }),
    X('happy', 'Happy', '😊', { left: eye({ open: 0.82, width: 1.3, tilt: -6, squint: 0.7, shine: 1.2 }), right: eye({ open: 0.82, width: 1.3, tilt: 6, squint: 0.7, shine: 1.2 }), color: '#6FA8F0', energy: 1.5, gaze: 'forward', blink: 0, fx: 'sparkle' }),
    X('excited', 'Excited', '🤩', { left: eye({ open: 1.16, width: 1.12, tilt: -6, shine: 1.55 }), right: eye({ open: 1.16, width: 1.12, tilt: 6, shine: 1.55 }), color: '#5FA2F4', squash: -0.04, energy: 2.0, wobble: 0.7, gaze: 'wander', blink: 4.5, fx: 'sparkle' }),
    X('sad', 'Sad', '😢', { left: eye({ open: 0.96, tilt: -3, lidDrop: 0.2, lidSlant: -0.75, shine: 1.15, dy: 0.06 }), right: eye({ open: 0.96, tilt: 3, lidDrop: 0.2, lidSlant: -0.75, shine: 1.15, dy: 0.06 }), color: '#6C80AA', squash: 0.1, energy: 0.4, wobble: 0.2, gaze: 'down', blink: 3, fx: 'tear' }),
    X('sleepy', 'Sleepy', '🥱', { left: eye({ open: 0.78, lidDrop: 0.55, shine: 0.8 }), right: eye({ open: 0.78, lidDrop: 0.55, shine: 0.8 }), color: '#7A8DB5', squash: 0.08, energy: 0.35, wobble: 0.15, gaze: 'down', blink: 1.9, fx: 'zzz' }),
    X('sleeping', 'Asleep', '😴', { left: eye({ open: 0.07, width: 1.2, tilt: -4 }), right: eye({ open: 0.07, width: 1.2, tilt: 4 }), color: '#71829F', squash: 0.14, energy: 0.25, wobble: 0.1, gaze: 'forward', blink: 0, fx: 'zzz' }),
    X('angry', 'Angry', '😠', { left: eye({ open: 0.92, tilt: -6, lidDrop: 0.36, lidSlant: 0.9, shine: 0.5 }), right: eye({ open: 0.92, tilt: 6, lidDrop: 0.36, lidSlant: 0.9, shine: 0.5 }), color: '#E0584F', squash: 0.08, energy: 1.2, wobble: 1.0, gaze: 'forward', blink: 0, fx: 'steam' }),
    X('embarrassed', 'Embarrassed', '😳', { left: eye({ open: 0.8, tilt: -4, squint: 0.2, lidDrop: 0.06, shine: 1.2 }), right: eye({ open: 0.8, tilt: 4, squint: 0.2, lidDrop: 0.06, shine: 1.2 }), color: '#E7A3BF', blush: 1, bodyTilt: 5, squash: 0.04, energy: 0.8, wobble: 0.9, gaze: 'shy', blink: 2 }),
    X('playful', 'Playful', '😜', { left: eye({ open: 0.78, tilt: -12, lidDrop: 0.26, lidSlant: 0.55, squint: 0.1 }), right: eye({ open: 1.12, width: 1.12, tilt: -4, shine: 1.35 }), color: '#76C7DA', bodyTilt: -8, energy: 1.6, wobble: 0.6, gaze: 'side', blink: 3, fx: 'sparkle' }),
    X('focused', 'Focused', '🎯', { left: eye({ open: 0.82, width: 0.92, tilt: -6, lidDrop: 0.15, lidSlant: 0.25, shine: 0.9 }), right: eye({ open: 0.82, width: 0.92, tilt: 6, lidDrop: 0.15, lidSlant: 0.25, shine: 0.9 }), color: '#5E8AD0', squash: 0.03, energy: 0.35, wobble: 0.1, gaze: 'forward', blink: 5.5 }),
    X('watching', 'Watching', '👀', { left: eye({ open: 1.0, shine: 1.1 }), right: eye({ open: 1.0, shine: 1.1 }), color: '#7E9AD0', bodyTilt: 3, energy: 0.6, wobble: 0.2, gaze: 'scan', blink: 4 }),
    X('music', 'Listening to music', '🎧', { left: eye({ open: 0.95, width: 1.2, tilt: -6, squint: 0.55, shine: 1.2 }), right: eye({ open: 0.95, width: 1.2, tilt: 6, squint: 0.55, shine: 1.2 }), color: '#8A7CE0', energy: 1.7, wobble: 0.5, gaze: 'forward', blink: 0, fx: 'notes' }),
    X('video', 'Reacting to video', '🍿', { left: eye({ open: 1.12, width: 1.08, shine: 1.35 }), right: eye({ open: 1.12, width: 1.08, shine: 1.35 }), color: '#62B0D8', squash: 0.04, energy: 0.6, wobble: 0.3, gaze: 'scan', blink: 5, fx: 'screen' }),
    X('love', 'In love', '🥰', { left: eye({ open: 0.9, width: 1.18, tilt: -6, squint: 0.55, shine: 1.6 }), right: eye({ open: 0.9, width: 1.18, tilt: 6, squint: 0.55, shine: 1.6 }), color: '#F0A5D2', blush: 0.7, energy: 1.4, gaze: 'forward', blink: 0, fx: 'hearts' }),
    X('bored', 'Bored', '😑', { left: eye({ open: 0.86, tilt: -6, lidDrop: 0.34, shine: 0.85 }), right: eye({ open: 0.86, tilt: 6, lidDrop: 0.34, shine: 0.85 }), color: '#7E92B8', squash: 0.05, energy: 0.45, wobble: 0.15, gaze: 'side', blink: 2.8 }),
    X('dizzy', 'Dizzy', '😵', { left: eye({ open: 1.0, tilt: -26 }), right: eye({ open: 1.0, tilt: 26 }), color: '#90B4B0', energy: 0.9, wobble: 2.4, gaze: 'spin', blink: 0, fx: 'stars' }),
    X('eating', 'Nom nom', '😋', { left: eye({ open: 0.9, width: 1.2, tilt: -6, squint: 0.5, shine: 1.2 }), right: eye({ open: 0.9, width: 1.2, tilt: 6, squint: 0.5, shine: 1.2 }), color: '#78A9E6', energy: 1.9, wobble: 0.4, gaze: 'forward', blink: 0, fx: 'sparkle', chew: 1 })
  ];
  const BY_ID = Object.fromEntries(EXPRESSIONS.map(e => [e.id, e]));
  const expressionIds = () => EXPRESSIONS.map(e => e.id);
  const getExpression = id => BY_ID[id] || BY_ID.idle;

  /** Companion vocabulary (shared with the native service) -> BLUE expression. */
  function resolve(expression, prop, pose, studyMode) {
    if (studyMode) return 'focused';
    const e = String(expression || 'idle');
    if (BY_ID[e] && !['happy', 'idle', 'dance'].includes(e)) return e;
    if (prop === 'headphones') return 'music';
    if (prop === 'popcorn') return 'video';
    if (prop === 'book' || prop === 'graduation_cap') return 'focused';
    switch (e) {
      case 'dance': return 'excited';
      case 'mischievous': case 'sassy': return 'playful';
      case 'yawn': return 'sleepy';
      case 'peek': return 'surprised';
      default: return BY_ID[e] ? e : 'idle';
    }
  }

  /* ------------------------------------------------------------- colour maths */
  const hexToRgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  function rgbToHsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
    if (mx !== mn) {
      const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6;
    }
    return [h, s, l];
  }
  function hslToRgb([h, s, l]) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const k = t => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return s === 0 ? [l * 255, l * 255, l * 255] : [k(h + 1 / 3) * 255, k(h) * 255, k(h - 1 / 3) * 255];
  }
  const rgbCss = ([r, g, b], a = 1) => 'rgba(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(b) + ',' + f(a) + ')';
  /** mid colour -> [core (light, leads), shell (dark, lags)] */
  function jellyTones(mid) {
    const [h, s, l] = rgbToHsl(mid);
    return [hslToRgb([h, clamp(s * 0.85, 0, 1), clamp(l + 0.2, 0, 0.88)]), hslToRgb([(h + 0.992) % 1, clamp(s * 1.1, 0, 1), clamp(l - 0.2, 0.05, 1)])];
  }

  /* -------------------------------------------------------------- body model */
  const BODY = { cx: 100, cy: 116, rx: 80, ryUp: 80, ryDown: 53, n: 12, groundY: 166 };
  const EYE_L = [79.5, 93.9], EYE_R = [119.5, 86.8], EYE_W = 22, EYE_H = 54;
  const basePoint = i => {
    const a = (i / BODY.n) * TAU, s = Math.sin(a), c = Math.cos(a);
    return [c * BODY.rx * (1 + 0.08 * Math.max(0, s)) + Math.max(0, -s) * 5, s * (s > 0 ? BODY.ryDown : BODY.ryUp)];
  };
  const BASE = Array.from({ length: BODY.n }, (_, i) => basePoint(i));
  function bodyPath(radial) {
    const n = BODY.n, P = BASE.map((p, i) => [BODY.cx + p[0] * (1 + (radial ? radial[i] : 0)), BODY.cy + p[1] * (1 + (radial ? radial[i] : 0))]);
    let d = 'M' + f(P[0][0]) + ' ' + f(P[0][1]);
    for (let i = 0; i < n; i++) {
      const p0 = P[(i + n - 1) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
      d += 'C' + f(p1[0] + (p2[0] - p0[0]) / 6) + ' ' + f(p1[1] + (p2[1] - p0[1]) / 6) + ' ' + f(p2[0] - (p3[0] - p1[0]) / 6) + ' ' + f(p2[1] - (p3[1] - p1[1]) / 6) + ' ' + f(p2[0]) + ' ' + f(p2[1]);
    }
    return d + 'Z';
  }

  /* ----------------------------------------------------------------- eyes */
  function eyeSvg(side, shape, gaze, lag, uid, blinkShut) {
    const base = side === 'L' ? EYE_L : EYE_R, sgn = side === 'L' ? 1 : -1;
    const w = EYE_W * shape.width, open = Math.max(0.05, shape.open * (1 - 0.94 * blinkShut)), hh = Math.max(2.2, EYE_H * open), r = Math.min(w / 2, hh / 2);
    const cx = base[0] + gaze[0] * 4.2 + lag[0], cy = base[1] + gaze[1] * 3.2 + lag[1] + shape.dy * EYE_H;
    const lidY = -hh / 2 + shape.lidDrop * hh, lidAng = shape.lidSlant * 24 * sgn;
    const R = w * 0.62, sqY = hh / 2 - shape.squint * hh * 0.95 + R;
    const mid = 'bm' + uid + side;
    let m = '<mask id="' + mid + '" maskUnits="userSpaceOnUse" x="-44" y="-70" width="88" height="140"><rect x="' + f(-w / 2) + '" y="' + f(-hh / 2) + '" width="' + f(w) + '" height="' + f(hh) + '" rx="' + f(r) + '" fill="#fff"/>';
    if (shape.lidDrop > 0.005 || Math.abs(shape.lidSlant) > 0.005) m += '<rect x="-60" y="-120" width="120" height="120" fill="#000" transform="translate(0 ' + f(lidY) + ') rotate(' + f(lidAng) + ')"/>';
    if (shape.squint > 0.01) m += '<circle cx="0" cy="' + f(sqY) + '" r="' + f(R) + '" fill="#000"/>';
    m += '</mask>';
    const k = Math.min(1, shape.width), s1 = 4.6 * shape.shine * k, s2 = 2.2 * shape.shine * k;
    const gx = gaze[0] * w * 0.1, gy = gaze[1] * hh * 0.06;
    return '<defs>' + m + '</defs><g transform="translate(' + f(cx) + ' ' + f(cy) + ') rotate(' + f(shape.tilt) + ')"><g mask="url(#' + mid + ')">' +
      '<rect x="' + f(-w / 2 - 1) + '" y="' + f(-hh / 2 - 1) + '" width="' + f(w + 2) + '" height="' + f(hh + 2) + '" rx="' + f(r + 1) + '" fill="#0b0b0e"/>' +
      '<circle cx="' + f(w * 0.035 + gx) + '" cy="' + f(-0.26 * hh + gy) + '" r="' + f(s1) + '" fill="#e6ecfb"/>' +
      '<circle cx="' + f(-w * 0.18 + gx) + '" cy="' + f(-0.02 * hh + gy) + '" r="' + f(s2) + '" fill="#e6ecfb"/></g></g>';
  }

  /* ------------------------------------------------------------------ fx */
  const star = (x, y, s, o, c) => '<path d="M' + f(x) + ' ' + f(y - s) + 'Q' + f(x) + ' ' + f(y) + ' ' + f(x + s) + ' ' + f(y) + 'Q' + f(x) + ' ' + f(y) + ' ' + f(x) + ' ' + f(y + s) + 'Q' + f(x) + ' ' + f(y) + ' ' + f(x - s) + ' ' + f(y) + 'Q' + f(x) + ' ' + f(y) + ' ' + f(x) + ' ' + f(y - s) + 'Z" fill="' + (c || '#fff') + '" opacity="' + f(o) + '"/>';
  const heart = (x, y, s, o, c) => '<path transform="translate(' + f(x) + ' ' + f(y) + ') scale(' + f(s) + ')" d="M0 4C-8-2-5-8 0-4 5-8 8-2 0 4Z" fill="' + c + '" opacity="' + f(o) + '"/>';
  function fxSvg(type, t) {
    const ph = (k, sp) => ((t * sp + k) % 1 + 1) % 1, fade = p => Math.sin(p * Math.PI);
    switch (type) {
      case 'question': { const b = Math.sin(t * 3) * 2; return '<g transform="translate(150 ' + f(34 + b) + ') rotate(' + f(Math.sin(t * 2) * 8) + ')" fill="none" stroke="#dfe8ff" stroke-width="4" stroke-linecap="round"><path d="M-6-6Q-6-14 1-14Q8-14 8-7Q8-2 1 1V5"/><circle cx="1" cy="12" r="1.2" fill="#dfe8ff"/></g>'; }
      case 'exclaim': { const s = 1 + Math.max(0, Math.sin(t * 9)) * 0.1; return '<g transform="translate(152 36) scale(' + f(s) + ')" fill="#fff"><rect x="-3" y="-15" width="6" height="18" rx="3"/><circle cx="0" cy="9" r="3.4"/></g>'; }
      case 'sweat': { const p = ph(0, 0.55); return '<path transform="translate(150 ' + f(52 + p * 26) + ')" d="M0-8Q6 0 0 5Q-6 0 0-8Z" fill="#cfeaff" opacity="' + f(0.9 * fade(p)) + '"/>'; }
      case 'tear': { const p = ph(0, 0.4); return '<path transform="translate(70 ' + f(112 + p * 40) + ')" d="M0-6Q5 0 0 4Q-5 0 0-6Z" fill="#cfe6ff" opacity="' + f(0.9 * fade(p)) + '"/>'; }
      case 'zzz': return [0, 0.33, 0.66].map(k => { const p = ph(k, 0.28); return '<path transform="translate(' + f(142 + p * 18) + ' ' + f(56 - p * 40) + ') scale(' + f(0.7 + p * 0.7) + ')" d="M-4-3H4L-4 4H4" fill="none" stroke="#e9f0ff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" opacity="' + f(fade(p)) + '"/>'; }).join('');
      case 'steam': return [0, 0.5].map(k => { const p = ph(k, 0.9); return '<circle cx="' + f(54 + k * 92) + '" cy="' + f(36 - p * 18) + '" r="' + f(4 + p * 6) + '" fill="#fff" opacity="' + f(0.55 * fade(p)) + '"/>'; }).join('');
      case 'hearts': return [0, 0.5].map(k => { const p = ph(k, 0.45); return heart(60 + k * 80 + Math.sin(p * 6) * 6, 52 - p * 36, 1.6 - p * 0.4, fade(p), '#ff9ccd'); }).join('');
      case 'notes': return [0, 0.5].map(k => { const p = ph(k, 0.5); return '<g transform="translate(' + f(150 - k * 100 + Math.sin(p * 7) * 5) + ' ' + f(60 - p * 42) + ')" opacity="' + f(fade(p)) + '" fill="#fff" stroke="#fff" stroke-width="2" stroke-linecap="round"><ellipse cx="0" cy="6" rx="4" ry="3" transform="rotate(-20)"/><path d="M3.6 5V-9Q10-6 8-0" fill="none"/></g>'; }).join('');
      case 'sparkle': return [0, 0.34, 0.67].map((k, i) => { const p = ph(k, 0.7); return star([48, 152, 100][i], [50, 46, 24][i], 3 + fade(p) * 5, fade(p)); }).join('');
      case 'stars': return [0, 1, 2].map(i => { const a = t * 4 + i * 2.09; return star(100 + Math.cos(a) * 46, 30 + Math.sin(a) * 9, 4, 0.95, '#ffe27a'); }).join('');
      case 'screen': return '<ellipse cx="100" cy="118" rx="58" ry="10" fill="#9fe3ff" opacity="' + f(0.16 + 0.1 * Math.abs(Math.sin(t * 7.3) * Math.sin(t * 2.1))) + '"/>';
      default: return '';
    }
  }

  /* ---------------------------------------------------------------- props */
  function propSvg(kind, t) {
    switch (kind) {
      case 'headphones': return '<path d="M26 108C20-14 180-14 174 108" fill="none" stroke="#2b2f55" stroke-width="7" stroke-linecap="round"/><rect x="14" y="94" width="20" height="38" rx="10" fill="#8a7ce0" stroke="#2b2f55" stroke-width="3"/><rect x="166" y="94" width="20" height="38" rx="10" fill="#8a7ce0" stroke="#2b2f55" stroke-width="3"/><rect x="18" y="99" width="5" height="14" rx="2.5" fill="#fff" opacity=".45"/><rect x="170" y="99" width="5" height="14" rx="2.5" fill="#fff" opacity=".45"/>';
      case 'popcorn': return '<g transform="translate(0 ' + f(Math.sin(t * 5) * 0.8) + ')"><circle cx="134" cy="122" r="7" fill="#fff6d8"/><circle cx="146" cy="119" r="8" fill="#ffefb8"/><circle cx="158" cy="123" r="7" fill="#fff6d8"/><path d="M126 128H166L162 170H130Z" fill="#e9484f"/><path d="M137 128L140 170M148 128V170M159 128L156 170" stroke="#fff" stroke-width="4"/></g>';
      case 'book': return '<path d="M56 140Q78 130 100 140Q122 130 144 140V168Q122 160 100 168Q78 160 56 168Z" fill="#f4f1e8" stroke="#3d4a7a" stroke-width="3" stroke-linejoin="round"/><path d="M100 140V168" stroke="#3d4a7a" stroke-width="2.4"/><path d="M64 148Q78 143 92 148M64 155Q78 150 92 155M108 148Q122 143 136 148" stroke="#9aa6cf" stroke-width="2" fill="none"/>';
      case 'graduation_cap': return '<g transform="rotate(-8 100 40)"><path d="M58 38L100 20 142 38 100 56Z" fill="#26356b"/><path d="M78 47V60Q100 70 122 60V47" fill="#1d2a57"/><path d="M142 38V58" stroke="#ffd35a" stroke-width="2.6"/><circle cx="142" cy="61" r="3.6" fill="#ffd35a"/></g>';
      case 'cheer': return star(40, 48, 6, 0.95, '#ffe27a') + star(162, 40, 7, 0.95, '#ffe27a') + star(172, 100, 4, 0.9);
      default: return '';
    }
  }

  /* ------------------------------------------------------------- frame -> svg */
  let UID = 0;
  function frameSvg(fr, uid, title, wardrobeSvg = '') {
    const core = fr.core, shell = fr.shell;
    const mid = [(core[0] + shell[0]) / 2, (core[1] + shell[1]) / 2, (core[2] + shell[2]) / 2];
    const path = bodyPath(fr.radial), b = fr.body, sh = fr.shadow, g = n => n + uid;
    const tf = 'translate(' + f(BODY.cx) + ' ' + f(BODY.groundY - fr.lift) + ') rotate(' + f(fr.rot) + ') rotate(' + f(b.stretchAng) + ') scale(' + f(1 + b.stretch) + ' ' + f(1 / (1 + b.stretch)) + ') rotate(' + f(-b.stretchAng) + ') scale(' + f(b.sx) + ' ' + f(b.sy) + ') translate(' + f(-BODY.cx) + ' ' + f(-BODY.groundY) + ')';
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" class="blue-art" role="img" aria-label="' + (title || 'BLUE') + '" data-expr="' + fr.expr + '">' +
      '<defs><radialGradient id="' + g('bg') + '" gradientUnits="userSpaceOnUse" cx="' + f(fr.coreX) + '" cy="' + f(fr.coreY - 14) + '" r="112"><stop offset="0" stop-color="' + rgbCss(core) + '"/><stop offset=".55" stop-color="' + rgbCss(mid) + '"/><stop offset="1" stop-color="' + rgbCss(shell) + '"/></radialGradient>' +
      '<radialGradient id="' + g('bc') + '" gradientUnits="userSpaceOnUse" cx="' + f(fr.coreX) + '" cy="' + f(fr.coreY) + '" r="58"><stop offset="0" stop-color="' + rgbCss(core, 0.9) + '"/><stop offset="1" stop-color="' + rgbCss(core, 0) + '"/></radialGradient>' +
      '<radialGradient id="' + g('bs') + '"><stop offset="0" stop-color="#fff" stop-opacity=".62"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="' + g('bk') + '"><stop offset="0" stop-color="#ff7aa8" stop-opacity=".85"/><stop offset="1" stop-color="#ff7aa8" stop-opacity="0"/></radialGradient>' +
      '<clipPath id="' + g('bp') + '"><path d="' + path + '"/></clipPath></defs>' +
      '<ellipse cx="100" cy="' + f(BODY.groundY + 6) + '" rx="' + f(sh.rx) + '" ry="6" fill="rgba(25,35,70,' + f(sh.a) + ')"/>' +
      '<g transform="' + tf + '">' + propSvg(fr.propBack, fr.t) +
      '<path d="' + path + '" fill="url(#' + g('bg') + ')"/>' +
      '<g clip-path="url(#' + g('bp') + ')"><circle cx="' + f(fr.coreX) + '" cy="' + f(fr.coreY) + '" r="58" fill="url(#' + g('bc') + ')"/>' +
      '<ellipse cx="100" cy="162" rx="52" ry="9" fill="' + rgbCss(core, 0.34) + '"/>' +
      '<ellipse cx="130" cy="62" rx="32" ry="15" fill="url(#' + g('bs') + ')" transform="rotate(-18 130 62)"/>' +
      '<ellipse cx="60" cy="72" rx="9" ry="5" fill="#fff" opacity=".5" transform="rotate(-38 60 72)"/>' +
      (fr.blush > 0.01 ? '<ellipse cx="62" cy="121" rx="17" ry="9" fill="url(#' + g('bk') + ')" opacity="' + f(clamp(fr.blush, 0, 1)) + '"/><ellipse cx="136" cy="113" rx="17" ry="9" fill="url(#' + g('bk') + ')" opacity="' + f(clamp(fr.blush, 0, 1)) + '"/>' : '') +
      '</g><path d="' + path + '" fill="none" stroke="' + rgbCss(shell, 0.55) + '" stroke-width="2"/>' +
      eyeSvg('L', fr.eyeL, fr.gaze, fr.lag, uid, fr.blink) + eyeSvg('R', fr.eyeR, fr.gaze, fr.lag, uid, fr.blink) +
      propSvg(fr.prop, fr.t) + '</g>' + fxSvg(fr.fx, fr.t) + (wardrobeSvg || '') + '</svg>';
  }

  /* ------------------------------------------------------- physics + rig */
  function spring(o, k, target, kk, c, dt) { o[k + 'V'] += ((target - o[k]) * kk - o[k + 'V'] * c) * dt; o[k] += o[k + 'V'] * dt; }
  const GAZE_TARGETS = {
    forward: () => [0, 0], down: () => [0, 0.7], side: () => [0.8, 0.1], shy: () => [-0.7, 0.55],
    wander: r => [(r() * 2 - 1) * 0.8, (r() * 2 - 1) * 0.5], inspect: r => [(r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), (r() * 2 - 1) * 0.6],
    dart: r => [(r() * 2 - 1) * 0.9, (r() * 2 - 1) * 0.7], scan: r => [(r() * 2 - 1), (r() * 2 - 1) * 0.15], up: () => [0.1, -0.7], spin: () => [0, 0]
  };
  const GAZE_EVERY = { forward: 99, down: 99, side: 99, shy: 1.6, wander: 2.2, inspect: 1.5, dart: 0.45, scan: 1.9, up: 99, spin: 99 };

  function createRig(seedNum, startExpr) {
    let seed = seedNum || 7;
    const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    const spec0 = getExpression(startExpr);
    const mk = s => { const o = {}; EYE_FIELDS.forEach(k => { o[k] = s[k]; o[k + 'V'] = 0; }); return o; };
    const rig = { spec: spec0, L: mk(spec0.left), R: mk(spec0.right), gaze: [0, 0], gazeV: [0, 0], gazeT: [0, 0], gazeClock: 0, blink: 0, blinkClock: 1.5, blinkPhase: -1, override: null, overrideUntil: 0, t: 0, rnd };
    const tones = jellyTones(hexToRgb(spec0.color));
    rig.core = tones[0].slice(); rig.shell = tones[1].slice();
    rig.setExpression = id => { rig.spec = getExpression(id); };
    rig.lookAt = (x, y, secs) => { rig.override = [clamp(x, -1, 1), clamp(y, -1, 1)]; rig.overrideUntil = rig.t + (secs || 1.2); };
    rig.update = dt => {
      rig.t += dt; const s = rig.spec;
      EYE_FIELDS.forEach(k => { spring(rig.L, k, s.left[k], 260, 20, dt); spring(rig.R, k, s.right[k], 260, 20, dt); });
      // living colour: the glowing core leads, the shell follows (diffusion lag)
      const tn = jellyTones(hexToRgb(s.color));
      for (let i = 0; i < 3; i++) { rig.core[i] += (tn[0][i] - rig.core[i]) * Math.min(1, dt * 9); rig.shell[i] += (tn[1][i] - rig.shell[i]) * Math.min(1, dt * 3.2); }
      rig.gazeClock -= dt;
      if (rig.override && rig.t > rig.overrideUntil) rig.override = null;
      if (s.gaze === 'spin') { const a = rig.t * 9; rig.gazeT = [Math.cos(a) * 0.8, Math.sin(a) * 0.8]; }
      else if (rig.override) rig.gazeT = rig.override;
      else if (rig.gazeClock <= 0) { rig.gazeT = GAZE_TARGETS[s.gaze](rnd); rig.gazeClock = (GAZE_EVERY[s.gaze] || 2) * (0.6 + rnd() * 0.8); }
      for (let i = 0; i < 2; i++) { rig.gazeV[i] += ((rig.gazeT[i] - rig.gaze[i]) * 320 - rig.gazeV[i] * 26) * dt; rig.gaze[i] = clamp(rig.gaze[i] + rig.gazeV[i] * dt, -1.2, 1.2); }
      if (rig.blinkPhase < 0) { rig.blinkClock -= dt; if (s.blink > 0 && rig.blinkClock <= 0) { rig.blinkPhase = 0; rig.blinkClock = s.blink * (0.6 + rnd() * 0.8); } rig.blink = 0; }
      else { const dur = s.id === 'sleepy' ? 0.5 : 0.17; rig.blinkPhase += dt / dur; rig.blink = Math.sin(clamp(rig.blinkPhase, 0, 1) * Math.PI); if (rig.blinkPhase >= 1) { rig.blinkPhase = -1; rig.blink = 0; } }
    };
    return rig;
  }

  function createBody() {
    const z = () => new Array(BODY.n).fill(0);
    return { sq: 0, sqV: 0, lean: 0, leanV: 0, hop: 0, hopV: 0, stretch: 0, stretchV: 0, stretchAng: 0, spin: 0, spinV: 0, lagX: 0, lagXV: 0, lagY: 0, lagYV: 0, radial: z(), radialV: z(), jitter: 0, bob: 0, t: 0 };
  }
  function kick(body, angle, strength) {
    for (let i = 0; i < BODY.n; i++) body.radialV[i] -= Math.cos((i / BODY.n) * TAU - angle) * strength * 9;
  }
  function stepBody(body, spec, pose, dt, motion, energyScale) {
    body.t += dt; const t = body.t, e = (spec.energy || 1) * energyScale, N = BODY.n;
    const poseSq = pose === 'sit' ? 0.07 : pose === 'curl' ? 0.2 : 0;
    const chew = spec.chew ? Math.sin(t * 11) * 0.05 : 0;
    const breath = Math.sin(t * TAU * (0.5 + 0.25 * e)) * 0.018 * (0.5 + e * 0.5);
    spring(body, 'sq', spec.squash + poseSq + breath + chew, 190, 9, dt);
    spring(body, 'lean', spec.bodyTilt + (pose === 'peek' ? 12 : 0) + Math.sin(t * 1.3) * 1.5 * e, 120, 7, dt);
    if (pose === 'cheer' && body.hop <= 0.01 && body.hopV <= 0) { body.hopV = 150; body.hop = 0.01; }
    if (body.hop > 0 || body.hopV > 0) {
      body.hopV -= 640 * dt; body.hop += body.hopV * dt;
      if (body.hop <= 0) { const v = -body.hopV; body.hop = 0; body.hopV = 0; body.sqV += v * 0.012; kick(body, Math.PI / 2, v * 0.0016); }
    }
    const sp = Math.hypot(motion.vx, motion.vy);
    if (sp > 1) body.stretchAng = Math.atan2(motion.vy, motion.vx) * 180 / Math.PI;
    spring(body, 'stretch', clamp(sp / 1700, 0, 0.34), 260, 13, dt);
    body.lagXV += ((-motion.vx * 0.004 - body.lagX) * 150 - body.lagXV * 10) * dt; body.lagX += body.lagXV * dt;
    body.lagYV += ((-motion.vy * 0.004 - body.lagY) * 150 - body.lagYV * 10) * dt; body.lagY += body.lagYV * dt;
    spring(body, 'spin', 0, 70, 8, dt);
    const R = body.radial, V = body.radialV;
    for (let i = 0; i < N; i++) V[i] += ((-R[i]) * 170 + (R[(i + N - 1) % N] + R[(i + 1) % N] - 2 * R[i]) * 80 - V[i] * 6.5) * dt;
    const jit = (spec.wobble > 0.9 ? (spec.wobble - 0.9) * 0.012 : 0) + body.jitter;
    for (let i = 0; i < N; i++) { if (jit > 0) V[i] += Math.sin(t * 38 + i * 1.9) * jit * 600 * dt; R[i] = clamp(R[i] + V[i] * dt, -0.3, 0.3); }
    body.bob = Math.sin(t * TAU * (0.8 + 0.35 * e)) * (1.6 + 1.7 * e) * (pose === 'sit' || pose === 'curl' ? 0.3 : 1);
    body.jitter = Math.max(0, body.jitter - dt * 0.05);
  }

  /* --------------------------------------------------------------- presets */
  // The same presets exist natively (BluePresets.kt). `run(c)` receives the live controller.
  const PRESETS = {
    bounce: { label: 'Bounce', run: c => { c.hop(190); c.later(520, () => c.hop(150)); c.later(960, () => c.hop(105)); } },
    wobble: { label: 'Wobble', run: c => { c.body.leanV += 220; c.poke(0, 5); c.later(300, () => c.poke(Math.PI, 4)); } },
    boing: { label: 'Boing', run: c => { c.body.sqV += 6; c.later(160, () => c.hop(260)); } },
    melt: { label: 'Melt', run: c => { c.body.sq = 0.3; c.body.sqV = 0.4; c.later(500, () => c.hop(110)); } },
    spin: { label: 'Spin-pop', run: c => { c.body.spinV = 2600; c.hop(170); } },
    shiver: { label: 'Shiver', run: c => { c.body.jitter = 0.07; c.expression('nervous', 1400); } },
    peek: { label: 'Peek-a-boo', run: c => { c.body.sq = 0.34; c.later(550, () => { c.hop(230); c.expression('surprised', 900); }); } }
  };
  const presetIds = () => Object.keys(PRESETS);

  /* ------------------------------------------------------- static + mount */
  function makeFrame(rig, body, o) {
    const spec = rig.spec, sy = clamp(1 - body.sq, 0.55, 1.45), pose = o.pose || 'float', pr = o.prop || 'none';
    const bx = Math.sin(rig.t * 0.6) * 10, by = Math.cos(rig.t * 0.45) * 7;
    return {
      expr: spec.id, t: rig.t, core: rig.core, shell: rig.shell, coreX: 100 + bx, coreY: 124 + by, radial: body.radial,
      body: { sx: 1 / sy, sy, stretch: body.stretch, stretchAng: body.stretchAng },
      lift: Math.max(0, body.hop) + body.bob + (pose === 'peek' ? -10 : 0), rot: body.lean + body.spin,
      shadow: { rx: Math.max(30, 52 - Math.max(0, body.hop) * 0.25), a: clamp(0.22 - Math.max(0, body.hop) * 0.0009, 0.06, 0.22) },
      eyeL: rig.L, eyeR: rig.R, gaze: rig.gaze, lag: [body.lagX, body.lagY], blink: rig.blink, blush: spec.blush,
      fx: o.fx === false ? 'none' : (pr === 'cheer' ? 'sparkle' : spec.fx),
      propBack: 'none', prop: pr
    };
  }

  function svg(opts) {
    const o = opts || {}, rig = createRig(o.seed || 3, o.expression || 'idle'), body = createBody(), spec = rig.spec;
    EYE_FIELDS.forEach(k => { rig.L[k] = spec.left[k]; rig.R[k] = spec.right[k]; });
    rig.t = o.time || 1; body.sq = spec.squash; body.lean = spec.bodyTilt;
    return frameSvg(makeFrame(rig, body, o), 's' + (++UID), o.title, o.wardrobeSvg);
  }

  function mount(el, opts) {
    const o = Object.assign({ expression: 'idle', pose: 'float', prop: 'none', fps: 45, energy: 1 }, opts || {});
    o.base = o.expression;
    const uid = 'm' + (++UID), rig = createRig(o.seed || 11, o.expression), body = createBody(), motion = { vx: 0, vy: 0 }, spec = rig.spec;
    const queue = []; let raf = 0, last = 0, clock = 0, running = false, revert = null, destroyed = false;
    const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    EYE_FIELDS.forEach(k => { rig.L[k] = spec.left[k]; rig.R[k] = spec.right[k]; });
    const ctl = {
      body, rig, options: o,
      later(ms, fn) { queue.push([clock + ms / 1000, fn]); queue.sort((a, b) => a[0] - b[0]); },
      hop(v) { body.hopV = Math.max(body.hopV, v * (reduce ? 0.4 : 1)); body.hop = Math.max(body.hop, 0.01); },
      poke(angle, s) { kick(body, angle, s); body.sqV += s * 0.9; },
      expression(id, forMs) {
        rig.setExpression(id); o.expression = id;
        if (revert) clearTimeout(revert);
        if (forMs) revert = setTimeout(() => { if (!destroyed) { rig.setExpression(o.base); o.expression = o.base; } }, forMs); else o.base = id;
      },
      set(next) { Object.assign(o, next || {}); if (next && next.expression) { o.base = next.expression; rig.setExpression(next.expression); } draw(); },
      look(x, y, secs) { rig.lookAt(x, y, secs); },
      push(vx, vy) { motion.vx = vx; motion.vy = vy; },
      preset(id) { const p = PRESETS[id]; if (p) p.run(ctl); },
      nudge() { ctl.poke(rig.rnd() * TAU, 4); rig.lookAt((rig.rnd() - 0.5) * 2, (rig.rnd() - 0.5), 0.8); },
      start() { if (running || destroyed) return; running = true; last = 0; raf = requestAnimationFrame(tick); },
      stop() { running = false; cancelAnimationFrame(raf); },
      destroy() { destroyed = true; ctl.stop(); if (revert) clearTimeout(revert); }
    };
    function draw() { if (el) el.innerHTML = frameSvg(makeFrame(rig, body, o), uid, o.title, o.wardrobeSvg); }
    function tick(now) {
      if (!running) return; raf = requestAnimationFrame(tick);
      if (!el.isConnected || document.hidden) { last = 0; return; }
      if (last && now - last < 1000 / o.fps) return;
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; last = now; clock += dt;
      while (queue.length && queue[0][0] <= clock) queue.shift()[1]();
      motion.vx *= 0.9; motion.vy *= 0.9;
      stepBody(body, rig.spec, o.pose, dt, motion, (o.energy || 1) * (reduce ? 0.4 : 1));
      rig.update(dt); draw();
    }
    draw(); if (o.autostart !== false) ctl.start();
    return ctl;
  }

  window.BlueArt = { EXPRESSIONS, expressionIds, getExpression, resolve, PRESETS, presetIds, svg, mount, BODY, EYE_FIELDS };
})();
