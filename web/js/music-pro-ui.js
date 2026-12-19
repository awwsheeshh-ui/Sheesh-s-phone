/* Music Pro — interface. Renders Home · Library · Search · Playlists · Now Playing on top of the engine in music-pro.js. */
(() => {
  'use strict';
  const MP = window.__MusicPro, Viz = window.MusicProViz;
  if (!MP || !Viz || window.ShytphoneMusicPro) return;
  const { C, root, settings, ls } = MP;
  const esc = C.esc, T = C.fmtTime;
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const doc = window.document;
  const $ = id => doc.getElementById(id);

  /* ───────────── icons ───────────── */
  const I = {
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>', library: '<path d="M4 4v16M9 4v16"/><rect x="13" y="4" width="7" height="16" rx="1.5" transform="rotate(-8 16 12)"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', playlist: '<path d="M3 6h12M3 12h12M3 18h7"/><path d="M19 7v10"/><circle cx="16.5" cy="17" r="2.5"/><path d="M19 7l3-1"/>',
    now: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.6"/><path d="M12 3a9 9 0 0 1 9 9"/>',
    play: '<path d="M7 4.6v14.8a1 1 0 0 0 1.5.86l12.3-7.4a1 1 0 0 0 0-1.72L8.5 3.74A1 1 0 0 0 7 4.6z" fill="currentColor" stroke="none"/>',
    pause: '<rect x="6" y="4" width="4.2" height="16" rx="1.3" fill="currentColor" stroke="none"/><rect x="13.8" y="4" width="4.2" height="16" rx="1.3" fill="currentColor" stroke="none"/>',
    next: '<path d="M5 5.2v13.6a.8.8 0 0 0 1.25.66L16 12.66a.8.8 0 0 0 0-1.32L6.25 4.54A.8.8 0 0 0 5 5.2z" fill="currentColor" stroke="none"/><path d="M19 5v14" stroke-width="2.4"/>',
    prev: '<path d="M19 5.2v13.6a.8.8 0 0 1-1.25.66L8 12.66a.8.8 0 0 1 0-1.32l9.75-6.8A.8.8 0 0 1 19 5.2z" fill="currentColor" stroke="none"/><path d="M5 5v14" stroke-width="2.4"/>',
    shuffle: '<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="M15 15l6 6"/><path d="M4 4l5 5"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    repeatOne: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/><path d="M11 10h1v4"/>',
    heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    heartFill: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" fill="currentColor"/>',
    more: '<circle cx="5" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="19" cy="12" r="1.5" fill="currentColor"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', back: '<path d="m15 18-6-6 6-6"/>', down: '<path d="m6 9 6 6 6-6"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', check: '<path d="M20 6 9 17l-5-5"/>',
    queue: '<path d="M3 6h13M3 12h13M3 18h8"/><path d="m16 15 5 3-5 3z" fill="currentColor"/>', timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2"/><path d="M9 2h6"/>',
    gauge: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>', sliders: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    volume: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor" fill-opacity=".15"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/>', mute: '<path d="M11 5 6 9H2v6h4l5 4z" fill="currentColor" fill-opacity=".15"/><path d="m22 9-6 6M16 9l6 6"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>', edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>', image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m4 18 5-5 4 4 3-3 4 4"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    album: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/>', pin: '<path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z"/>', pinFill: '<path d="M12 17v5"/><path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z" fill="currentColor"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>', starFill: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill="currentColor"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', chart: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>', sync: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 21v-5h5"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/>',
    share: '<path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>', up: '<path d="m18 15-6-6-6 6"/>', playNext: '<path d="M3 6h13M3 12h8M3 18h8"/><path d="M18 11v9M13.5 15.5h9"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>', warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v5M12 18v.01"/>', music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    cassette: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="8.5" cy="12" r="2"/><circle cx="15.5" cy="12" r="2"/><path d="M7 16h10"/>', wave: '<path d="M3 12h2M7 8v8M11 4v16M15 9v6M19 7v10M22 12h-1"/>', vinyl: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><path d="M18.5 3.5 16 9"/>', classic: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 16l3-4 2 2.5 3-4"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    libRemove: '<path d="M4 6h10M4 12h7M4 18h7"/><path d="m15 14 6 6M21 14l-6 6"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>', selectAll: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="m8 12 3 3 5-6"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>', sort: '<path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>',
    palette: '<circle cx="13.5" cy="6.5" r="1"/><circle cx="17.5" cy="10.5" r="1"/><circle cx="8.5" cy="7.5" r="1"/><circle cx="6.5" cy="12.5" r="1"/><path d="M12 2a10 10 0 0 0 0 20 2 2 0 0 0 2-2c0-.6-.3-1.1-.6-1.5-.4-.4-.4-1.5.6-1.5h2.3a4 4 0 0 0 4-4C20.3 6 16.5 2 12 2z"/>',
    headphones: '<path d="M3 14v-2a9 9 0 0 1 18 0v2"/><path d="M21 15v3a2 2 0 0 1-2 2h-1v-6h1a2 2 0 0 1 2 2zM3 15v3a2 2 0 0 0 2 2h1v-6H5a2 2 0 0 0-2 2z"/>',
    hdd: '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M3 13l2.5-8h13L21 13M7 16.5h.01M11 16.5h.01"/>',
    grip: '<circle cx="9" cy="6" r="1.2" fill="currentColor"/><circle cx="15" cy="6" r="1.2" fill="currentColor"/><circle cx="9" cy="12" r="1.2" fill="currentColor"/><circle cx="15" cy="12" r="1.2" fill="currentColor"/><circle cx="9" cy="18" r="1.2" fill="currentColor"/><circle cx="15" cy="18" r="1.2" fill="currentColor"/>'
  };
  const svg = (n, s) => '<svg class="mp-i" viewBox="0 0 24 24" width="' + (s || 22) + '" height="' + (s || 22) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (I[n] || '') + '</svg>';
  const btn = (act, icon, label, attrs, cls, size) => '<button type="button" class="mp-ibtn ' + (cls || '') + '" data-act="' + act + '" aria-label="' + esc(label) + '" title="' + esc(label) + '" ' + (attrs || '') + '>' + svg(icon, size || 22) + '</button>';

  /* ───────────── state ───────────── */
  let page = 'home', stack = [], libTab = ls.get('libTab', 'tracks'), libFilter = 'all', search = '', searchScope = 'all', selecting = false;
  const selection = new Set();
  let plSort = ls.get('plSort', 'recent'), trackSort = settings.sort || 'recent', seeking = false, vizCtl = null, nowKey = '', sheetOpen = false, renderQueued = 0;
  const scrollPos = {};
  const reduced = () => settings.reduce || !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const greetName = () => (window.Telegram?.WebApp?.initDataUnsafe?.user?.first_name || '').trim();

  /* ───────────── shell ───────────── */
  root.insertAdjacentHTML('afterbegin',
    '<div class="mp-shell">' +
    '<header class="mp-top" id="mpTop"><button type="button" class="mp-ibtn" id="mpClose" data-act="close-app" aria-label="Close Music Pro">' + svg('back') + '</button><button type="button" class="mp-ibtn hidden" id="mpBack" data-act="back" aria-label="Back">' + svg('back') + '</button>' +
    '<div class="mp-top-title"><span class="mp-eyebrow"><i class="mp-logo" aria-hidden="true"></i>MUSIC PRO</span><h2 id="mpTitle">Home</h2></div><div class="mp-top-actions" id="mpActions"></div></header>' +
    '<div class="mp-selhead hidden" id="mpSelHead"><button type="button" class="mp-ibtn sm" data-act="sel-done" aria-label="Exit selection">' + svg('x', 20) + '</button><strong id="mpSelCount">Select songs</strong><button type="button" class="mp-chip sm" data-act="sel-all" id="mpSelAll">Select all</button><button type="button" class="mp-chip sm" data-act="sel-none" id="mpSelNone">Deselect all</button></div>' +
    '<div class="mp-body"><main class="mp-scroll" id="mpScroll"><div id="mpMain"></div></main>' +
    '<section class="mp-now" id="mpNow" aria-label="Now playing"></section></div>' +
    '<div class="mp-dock" id="mpDock">' +
    '<div class="mp-toast" id="mpToast" role="status" aria-live="polite"></div>' +
    '<div class="mp-mini hidden" id="mpMini" role="button" tabindex="0" data-act="open-now" aria-label="Open now playing"></div>' +
    '<div class="mp-selbar hidden" id="mpSelBar" role="toolbar" aria-label="Selected songs">' + [['sel-play', 'play', 'Play'], ['sel-enqueue', 'queue', 'Queue'], ['sel-add', 'playlist', 'Playlist'], ['sel-fav', 'heart', 'Favorite'], ['sel-remove', 'libRemove', 'Remove', 'warn'], ['sel-delete', 'trash', 'Delete', 'danger']].map(([a, ic, l, c]) => '<button type="button" data-act="' + a + '" data-need class="' + (c || '') + '" aria-label="' + l + '">' + svg(ic, 22) + '<span>' + l + '</span></button>').join('') + '</div>' +
    '<nav class="mp-nav" aria-label="Music Pro sections">' + [['home', 'home', 'Home', 'Home'], ['library', 'library', 'Library', 'Library'], ['search', 'search', 'Search', 'Search'], ['playlists', 'playlist', 'Playlists', 'Playlists'], ['now', 'now', 'Now Playing', 'Playing']].map(([p, ic, l, s]) => '<button type="button" data-act="tab" data-page="' + p + '" aria-label="' + l + '">' + svg(ic, 22) + '<span>' + s + '</span></button>').join('') + '</nav></div>' +
    '<div class="mp-sheet-host" id="mpSheetHost" aria-hidden="true"><div class="mp-sheet-scrim" data-act="close-sheet"></div><div class="mp-sheet" id="mpSheet" role="dialog" aria-modal="true"></div></div>' +
    '<div class="mp-dlg-host" id="mpDlgHost" aria-hidden="true"><div class="mp-sheet-scrim" data-act="dlg-cancel"></div><div class="mp-dlg" id="mpDlg" role="alertdialog" aria-modal="true"></div></div>' +
    '<input type="file" id="mpFilePick" accept="audio/*,.flac,.opus,.m4a,.aac,.wav,.ogg,.aiff,.aif,.wma,.amr,.mid,.midi" multiple hidden>' +
    '<input type="file" id="mpFolderPick" webkitdirectory multiple hidden>' +
    '<input type="file" id="mpImgPick" accept="image/*" hidden></div>');
  const main = $('mpMain'), scroller = $('mpScroll');

  /* ───────────── theme ───────────── */
  function applyTheme() {
    const th = settings.theme === 'auto' ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : settings.theme;
    root.dataset.theme = th; root.style.setProperty('--mp-accent', settings.accent);
    const n = parseInt(settings.accent.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    root.style.setProperty('--mp-accent-rgb', r + ',' + g + ',' + b); root.style.setProperty('--mp-on-accent', (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#14110f' : '#fff');
    root.classList.toggle('mp-reduce', reduced());
  }
  applyTheme();

  /* ───────────── artwork hydration (lazy) ───────────── */
  const hue = s => C.hashStr(s) % 360;
  const artIO = 'IntersectionObserver' in window ? new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { artIO.unobserve(e.target); hydrate(e.target); } }, { root: scroller, rootMargin: '400px 0px' }) : null;
  const COVER_ICON = { t: 'music', al: 'album', ar: 'user', pl: 'playlist' };
  function coverEl(kind, id, cls, label, seed) {
    const h = hue(seed || label || id);
    return '<span class="mp-cover ' + (cls || '') + '" data-art="' + kind + ':' + esc(id) + '" style="--h1:' + h + ';--h2:' + ((h + 48) % 360) + '"><b>' + svg(COVER_ICON[kind] || 'music', 36) + '</b></span>';
  }
  /* Average artwork colour (saturation-weighted, brightness normalised) used for ambient backgrounds. Cached per URL. */
  const tintCache = new Map();
  function tintOf(url) {
    if (!url) return Promise.resolve(null);
    if (tintCache.has(url)) return Promise.resolve(tintCache.get(url));
    return new Promise(res => {
      const img = new Image();
      img.onload = () => {
        try {
          const c = doc.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d'); x.drawImage(img, 0, 0, 8, 8); const d = x.getImageData(0, 0, 8, 8).data;
          let r = 0, g = 0, b = 0, w = 0;
          for (let i = 0; i < d.length; i += 4) { const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]), wt = 1 + (mx - mn) / 48; r += d[i] * wt; g += d[i + 1] * wt; b += d[i + 2] * wt; w += wt; }
          r /= w; g /= w; b /= w; const k = Math.min(1.7, 185 / (Math.max(r, g, b) || 1));
          const out = [r, g, b].map(v => Math.round(Math.min(255, v * k))).join(','); tintCache.set(url, out); res(out);
        } catch (_) { tintCache.set(url, null); res(null); }
      };
      img.onerror = () => res(null); img.src = url;
    });
  }
  const setTint = (el, url) => { if (!el || !url) return; tintOf(url).then(t => { if (t) el.style.setProperty('--mp-tint', t); }); };
  /* Play/pause icon that morphs: both glyphs are stacked and cross-faded by the .is-playing state of an ancestor. */
  const ppIcon = s => '<span class="mp-pp" style="width:' + s + 'px;height:' + s + 'px">' + svg('play', s).replace('class="mp-i"', 'class="mp-i pp-play"') + svg('pause', s).replace('class="mp-i"', 'class="mp-i pp-pause"') + '</span>';
  async function artUrlOf(kind, id) {
    if (kind === 't') { const t = MP.byId(id); if (!t) return null; const a = await MP.getArt(t); if (a.kind !== 'generated') return a.url; const n = await MP.nativeArt(t); return n || null; }
    if (kind === 'al') { const a = MP.lib().albums.get(id); if (!a) return null; if (MP.covers['al:' + id]) return MP.covers['al:' + id]; for (const v of a.tracks.slice(0, 12)) { const r = await MP.getArt(v); if (r.kind !== 'generated') return r.url; } return null; }
    if (kind === 'pl') { if (MP.covers['pl:' + id]) return MP.covers['pl:' + id]; return null; }
    if (kind === 'ar') { const a = MP.lib().artists.get(id); if (!a) return null; for (const v of a.tracks.slice(0, 10)) { const r = await MP.getArt(v); if (r.kind !== 'generated') return r.url; } return null; }
    return null;
  }
  async function hydrate(el) {
    const [kind, ...rest] = (el.dataset.art || '').split(':'), id = rest.join(':');
    if (kind === 'pl' && !MP.covers['pl:' + id]) { // mosaic of the first four tracks' artwork
      const p = MP.plById(id); if (!p) return; const urls = [];
      for (const tid of p.trackIds.slice(0, 12)) { if (urls.length >= 4) break; const t = MP.byId(tid); if (!t) continue; const u = await artUrlOf('t', tid); if (u) urls.push(u); }
      if (urls.length) { el.classList.add('mosaic'); el.style.backgroundImage = ''; if (el.classList.contains('xl')) setTint(el.closest('.mp-herowrap'), urls[0]); el.innerHTML = '<div class="mp-mos n' + Math.min(4, urls.length) + '">' + urls.slice(0, 4).map(u => '<i style="background-image:url(\'' + u + '\')"></i>').join('') + '</div>'; }
      return;
    }
    const u = await artUrlOf(kind, id); if (!u || !el.isConnected) return;
    el.style.backgroundImage = 'url("' + u + '")'; el.classList.add('has-art'); el.firstElementChild && (el.firstElementChild.style.opacity = 0); if (el.classList.contains('xl')) setTint(el.closest('.mp-herowrap'), u);
  }
  function observeArt(scope) { (scope || root).querySelectorAll('[data-art]:not([data-h])').forEach(el => { el.dataset.h = '1'; artIO ? artIO.observe(el) : hydrate(el); }); }
  MP.on('art', () => { root.querySelectorAll('[data-art][data-h]').forEach(el => { if (!el.classList.contains('has-art') || el.dataset.art.startsWith('pl:') || el.dataset.art.startsWith('al:')) { delete el.dataset.h; } }); observeArt(); if (page === 'now') { const t = MP.byId(MP.cur); if (t) { const v = MP.V(t); MP.getArt(v).then(a => a.kind === 'generated' ? MP.nativeArt(t) : a.url).then(u => { if (u && page === 'now' && MP.cur === t.id) { mountViz(v, u); tint(u); } }); } } renderMini(); });

  /* ───────────── list helpers ───────────── */
  const badge = v => { const e = MP.verified[v.id]; if (e && e !== 'ok') return '<i class="mp-warn" title="' + esc(e) + '">' + svg('warn', 14) + '</i>'; const m = MP.meta[v.id]; if (m && m.f) { const p = C.playability(m.f, s => MP.curEl().canPlayType(s)); if (p.status === 'unsupported') return '<i class="mp-warn" title="' + esc(p.reason) + '">' + svg('warn', 14) + '</i>'; } return ''; };
  function row(v, ctx, o) {
    const opt = o || {}, isCur = MP.cur === v.id, sel = selecting && selection.has(v.id);
    return '<div class="mp-row' + (isCur ? ' cur' : '') + (sel ? ' sel' : '') + '" data-act="' + (selecting ? 'toggle-select' : 'play-track') + '" data-id="' + v.id + '" data-ctx="' + esc(ctx) + '" role="button" tabindex="0">' +
      (selecting ? '<span class="mp-check">' + (sel ? svg('check', 16) : '') + '</span>' : '') + coverEl('t', v.id, 'sm', v.title, v.albumKey) +
      '<span class="mp-row-copy"><strong>' + esc(v.title) + '</strong><small>' + esc([v.artist || 'Unknown artist', v.album].filter(Boolean).join(' · ')) + '</small></span>' +
      (isCur ? '<i class="mp-eq' + (MP.playing() ? ' on' : '') + '"><em></em><em></em><em></em></i>' : '') + badge(v) + (MP.favs.has(v.id) ? '<i class="mp-fav sm">' + svg('heartFill', 14) + '</i>' : '') +
      (opt.extra ? '<small class="mp-dim">' + opt.extra + '</small>' : '<small class="mp-dim">' + T(v.duration) + '</small>') +
      (selecting ? '' : '<button type="button" class="mp-ibtn sm" data-act="track-menu" data-id="' + v.id + '" data-ctx="' + esc(ctx) + '" aria-label="More options for ' + esc(v.title) + '">' + svg('more', 20) + '</button>') + '</div>';
  }
  const card = (act, attrs, cover, title, sub, cls) => '<div class="mp-card ' + (cls || '') + '" data-act="' + act + '" ' + attrs + ' role="button" tabindex="0">' + cover + '<strong>' + esc(title) + '</strong><small>' + esc(sub) + '</small></div>';
  const shelf = (title, inner, more) => inner ? '<section class="mp-shelf"><div class="mp-shelf-h"><h3>' + esc(title) + '</h3>' + (more || '') + '</div><div class="mp-hs">' + inner + '</div></section>' : '';
  const trackCard = (v, ctx) => card('play-track', 'data-id="' + v.id + '" data-ctx="' + esc(ctx) + '"', coverEl('t', v.id, 'lg', v.title, v.albumKey), v.title, v.artist || 'Unknown artist');
  const albumCard = a => card('open-album', 'data-key="' + esc(a.key) + '"', coverEl('al', a.key, 'lg', a.name, a.key), a.name, a.artist + (a.year ? ' · ' + a.year : ''));
  const plCard = p => card('open-playlist', 'data-id="' + esc(p.id) + '"', coverEl('pl', p.id, 'lg', p.name, p.id), p.name, plural(p.trackIds.length, 'song') + (p.pinned ? ' · pinned' : ''));
  const empty = (icon, title, text, actions) => '<div class="mp-empty">' + '<span class="mp-empty-ic">' + svg(icon, 38) + '</span><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p>' + (actions || '') + '</div>';
  const dur = ids => ids.reduce((s, id) => s + (Number(MP.byId(id)?.duration) || 0), 0);

  /* virtualised list: renders only rows near the viewport (handles very large libraries) */
  const vls = [];
  function vlist(id, items, rowFn, h) { vls.push({ id, items, rowFn, h, from: -1, to: -1 }); return '<div class="mp-vl" id="' + id + '" style="height:' + items.length * h + 'px"></div>'; }
  function paintVL(force) {
    for (const vl of vls) {
      const el = $(vl.id); if (!el) continue;
      const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top, vh = scroller.clientHeight;
      const from = Math.max(0, Math.floor((-top - 400) / vl.h)), to = Math.min(vl.items.length, Math.ceil((-top + vh + 400) / vl.h));
      if (!force && from === vl.from && to === vl.to) continue; vl.from = from; vl.to = to;
      el.innerHTML = vl.items.slice(from, to).map((it, i) => '<div class="mp-vl-r" style="top:' + (from + i) * vl.h + 'px;height:' + vl.h + 'px">' + vl.rowFn(it) + '</div>').join(''); observeArt(el);
    }
  }
  let scrollRaf = 0, scrollBusy = false, scrollIdle = 0, pendingScrollRender = false; scroller.addEventListener('scroll', () => { scrollBusy = true; clearTimeout(scrollIdle); scrollIdle = setTimeout(() => { scrollBusy = false; if (pendingScrollRender) { pendingScrollRender = false; scheduleRender(); } }, 180); if (!scrollRaf) scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; paintVL(); }); }, { passive: true });

  /* ───────────── track sets / contexts ───────────── */
  let curStats = null; // computed once per sort, not once per comparison
  const sorters = {
    recent: (a, b) => (Number(b.date) || 0) - (Number(a.date) || 0) || b.id - a.id, title: (a, b) => a.title.localeCompare(b.title), artist: (a, b) => (a.artist || '~').localeCompare(b.artist || '~') || a.title.localeCompare(b.title),
    album: (a, b) => (a.album || '~').localeCompare(b.album || '~') || a.title.localeCompare(b.title), duration: (a, b) => (b.duration || 0) - (a.duration || 0),
    plays: (a, b) => (curStats.counts.get(b.id) || 0) - (curStats.counts.get(a.id) || 0), played: (a, b) => (curStats.last.get(b.id) || 0) - (curStats.last.get(a.id) || 0)
  };
  const isImported = v => !!(v.fileUrl || v.storedLocation || v.source === 'local-saf');
  function filtered(filter, sort) {
    const L = MP.lib().views; let out;
    if (filter === 'favs') out = L.filter(v => MP.favs.has(v.id));
    else if (filter === 'played') { const ids = C.recentTrackIds(MP.history, MP.recentSeed, 500); const m = new Map(L.map(v => [v.id, v])); return ids.map(id => m.get(id)).filter(Boolean); }
    else if (filter === 'imported') out = L.filter(isImported);
    else out = L.slice();
    if (filter === 'added') return out.sort(sorters.recent);
    if (sort === 'plays' || sort === 'played') curStats = MP.stats();
    return out.sort(sorters[sort] || sorters.recent);
  }
  function ctxIds(ctx) {
    const [k, ...r] = ctx.split(':'), key = r.join(':'), lib = MP.lib();
    if (k === 'songs') { const [f, s] = key.split(':'); return filtered(f || 'all', s || trackSort).map(v => v.id); }
    if (k === 'album') return (lib.albums.get(key)?.tracks || []).map(v => v.id);
    if (k === 'artist') return (lib.artists.get(key)?.tracks || []).map(v => v.id);
    if (k === 'folder') return (lib.folders.get(key)?.tracks || []).map(v => v.id);
    if (k === 'pl') return (MP.plById(key)?.trackIds || []).filter(id => MP.byId(id));
    if (k === 'list') return listIds(key);
    if (k === 'search') return searchTracks().map(v => v.id);
    if (k === 'queue') return MP.q.order.slice();
    return filtered('all', 'recent').map(v => v.id);
  }
  function listIds(name) {
    if (name === 'recent') return C.recentTrackIds(MP.history, MP.recentSeed, 30).filter(id => MP.byId(id));
    if (name === 'favs') return filtered('favs', 'title').map(v => v.id);
    if (name === 'added') return filtered('added').slice(0, 30).map(v => v.id);
    if (name === 'suggest') return suggestions().map(v => v.id);
    if (name === 'discovered') return MP.stats().discovered.filter(id => MP.byId(id));
    return [];
  }
  const suggestions = () => C.suggest(MP.lib().views, MP.history, MP.legacyPlays, 20, C.recentTrackIds(MP.history, MP.recentSeed, 6));
  const ctxLabel = ctx => { const [k, ...r] = ctx.split(':'), key = r.join(':'); return k === 'album' ? (MP.lib().albums.get(key)?.name || 'Album') : k === 'artist' ? (MP.lib().artists.get(key)?.name || 'Artist') : k === 'pl' ? (MP.plById(key)?.name || 'Playlist') : k === 'folder' ? key : k === 'search' ? 'Search results' : k === 'list' ? ({ recent: 'Recently played', favs: 'Favourites', added: 'Recently added', suggest: 'Suggested for you', discovered: 'Recently discovered' }[key] || 'Library') : 'Your library'; };

  /* ───────────── pages ───────────── */
  const greeting = () => { const h = new Date().getHours(); return (h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'); };
  function libraryNotice() {
    if (MP.loadingLib && !MP.tracks.length) return '<div class="mp-skel"><i></i><i></i><i></i><i></i><i></i></div>';
    if (MP.libError) return '<div class="mp-banner err"><b>' + esc(MP.libError.message) + '</b>' + (MP.libError.code === 'ANDROID_AUDIO_PERMISSION_REQUIRED' ? '<button type="button" class="mp-btn" data-act="request-audio">Allow access</button>' : '<button type="button" class="mp-btn" data-act="reload">Retry</button>') + '</div>';
    return '';
  }
  function emptyLibrary() {
    return libraryNotice() || empty('music', 'Your library is empty', 'Import audio files or a whole folder from your phone. Music Pro reads embedded tags and artwork automatically.', '<div class="mp-btnrow"><button type="button" class="mp-btn primary" data-act="import-files">' + svg('plus', 18) + 'Import files</button><button type="button" class="mp-btn" data-act="import-folder">Import folder</button></div>');
  }
  function pageHome() {
    const lib = MP.lib(), views = lib.views; if (!views.length) return emptyLibrary();
    const cont = MP.resumeCandidates();
    const recentIds = listIds('recent'), recentV = recentIds.map(id => MP.V(MP.byId(id))).slice(0, 14);
    const seenAlb = new Set(), recentAlbums = []; for (const v of recentV) { if (!v.album || seenAlb.has(v.albumKey)) continue; seenAlb.add(v.albumKey); const a = lib.albums.get(v.albumKey); if (a) recentAlbums.push(a); }
    const favV = filtered('favs', 'recent').slice(0, 14), added = filtered('added').slice(0, 14), sug = suggestions().slice(0, 14);
    const topArtist = MP.stats().artists[0]?.key, pls = MP.playlists.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 10);
    const artists = [...lib.artists.values()].sort((a, b) => (MP.favArtists.has(b.key) - MP.favArtists.has(a.key)) || b.tracks.length - a.tracks.length || a.name.localeCompare(b.name)).slice(0, 14);
    const albums = [...lib.albums.values()].filter(a => !a.single).sort((a, b) => (MP.pinAlbums.has(b.key) - MP.pinAlbums.has(a.key)) || a.name.localeCompare(b.name)).slice(0, 14);
    const see = to => '<button class="mp-link" data-act="quick" data-to="' + to + '">See all</button>';
    let h = '<div class="mp-quick">' + [['albums', 'album', 'Albums'], ['artists', 'user', 'Artists'], ['playlists', 'playlist', 'Playlists'], ['folders', 'folder', 'Folders']].map(([t, ic, l]) => '<button type="button" data-act="quick" data-to="' + t + '">' + svg(ic, 18) + l + '</button>').join('') + '<button type="button" data-act="open-stats">' + svg('chart', 18) + 'Insights</button></div>';
    if (cont) { const ct = cont.track, pct = ct.duration ? Math.max(2, Math.min(100, Math.round(cont.pos / ct.duration * 100))) : 0; h += '<div class="mp-continue" data-act="resume-session" role="button" tabindex="0">' + coverEl('t', ct.id, 'md', ct.title, ct.albumKey) + '<span><small>CONTINUE LISTENING</small><strong>' + esc(ct.title) + '</strong><em>' + esc(ct.artist || 'Unknown artist') + ' · resume at ' + T(cont.pos) + '</em><u class="mp-cont-bar"><i style="width:' + pct + '%"></i></u></span><i class="mp-play-dot">' + svg('play', 20) + '</i></div>'; }
    h += shelf('Recently played', recentV.map(v => trackCard(v, 'list:recent')).join(''), '<button class="mp-link" data-act="open-history">History</button>');
    h += shelf('Recently added', added.map(v => trackCard(v, 'list:added')).join(''), '<button class="mp-link" data-act="open-library" data-filter="added">See all</button>');
    h += shelf('Favorite tracks', favV.map(v => trackCard(v, 'list:favs')).join(''), '<button class="mp-link" data-act="open-library" data-filter="favs">See all</button>');
    h += shelf('Your playlists', pls.map(plCard).join(''), see('playlists'));
    h += shelf('Recently played albums', recentAlbums.slice(0, 10).map(albumCard).join(''));
    h += shelf('Artists', artists.map(a => card('open-artist', 'data-key="' + esc(a.key) + '"', coverEl('ar', a.key, 'lg round', a.name, a.key), a.name, plural(a.tracks.length, 'track'), 'artist')).join(''), see('artists'));
    h += shelf('Albums', albums.map(albumCard).join(''), see('albums'));
    h += shelf(topArtist ? 'Because you listen to ' + topArtist : 'Suggested listening', sug.map(v => trackCard(v, 'list:suggest')).join(''));
    return h + '<div class="mp-pad"></div>';
  }
  const chips = (act, items, active, attr) => '<div class="mp-chips">' + items.map(([k, l]) => '<button type="button" class="mp-chip' + (k === active ? ' on' : '') + '" data-act="' + act + '" data-' + (attr || 'v') + '="' + k + '">' + esc(l) + '</button>').join('') + '</div>';
  const TRACK_SORTS = [['recent', 'Recently added'], ['title', 'Title'], ['artist', 'Artist'], ['album', 'Album'], ['duration', 'Longest'], ['plays', 'Most played'], ['played', 'Last played']];
  const PL_SORTS = [['recent', 'Recently updated'], ['name', 'Name'], ['tracks', 'Track count'], ['duration', 'Duration'], ['created', 'Newest']];
  const sortLabel = (list, k) => (list.find(x => x[0] === k) || list[0])[1];
  function pageLibrary() {
    const lib = MP.lib(); let h = chips('lib-tab', [['tracks', 'Tracks'], ['albums', 'Albums'], ['artists', 'Artists'], ['playlists', 'Playlists'], ['folders', 'Folders']], libTab);
    if (libTab === 'playlists') return h + pagePlaylists();
    if (!lib.views.length) return h + emptyLibrary();
    if (libTab === 'tracks') {
      const list = filtered(libFilter, trackSort), ctx = 'songs:' + libFilter + ':' + trackSort;
      h += chips('lib-filter', [['all', 'All songs'], ['added', 'Recently added'], ['played', 'Recently played'], ['favs', 'Favorites'], ['imported', 'Imported']], libFilter, 'f');
      h += '<div class="mp-toolbar"><span>' + plural(list.length, 'track') + ' · ' + C.fmtLong(dur(list.map(v => v.id))) + '</span><button type="button" class="mp-btn sm" data-act="sort-sheet" data-kind="tr">' + svg('sort', 15) + esc(sortLabel(TRACK_SORTS, trackSort)) + '</button></div>' +
        '<div class="mp-btnrow tight"><button type="button" class="mp-btn sm primary" data-act="play-ctx" data-ctx="' + esc(ctx) + '">' + svg('play', 14) + 'Play</button><button type="button" class="mp-btn sm" data-act="shuffle-ctx" data-ctx="' + esc(ctx) + '">' + svg('shuffle', 14) + 'Shuffle</button><button type="button" class="mp-btn sm" data-act="start-select">' + svg('check', 14) + 'Select</button></div>';
      if (!list.length) return h + empty(libFilter === 'favs' ? 'heart' : 'music', libFilter === 'favs' ? 'No favorites yet' : 'Nothing here yet', libFilter === 'favs' ? 'Tap the heart on any track to keep it close.' : libFilter === 'played' ? 'Songs you play show up here.' : 'Try another filter.');
      return h + vlist('vlTracks', list, v => row(v, ctx), 62);
    }
    if (libTab === 'albums') {
      const al = [...lib.albums.values()].sort((a, b) => (MP.pinAlbums.has(b.key) - MP.pinAlbums.has(a.key)) || a.name.localeCompare(b.name));
      const miss = MP.missingArtworkAlbums().length;
      return h + (miss ? '<div class="mp-banner"><span>' + svg('image', 18) + plural(miss, 'album') + ' without artwork</span><button type="button" class="mp-btn sm" data-act="find-art">Find artwork</button></div>' : '') +
        '<div class="mp-grid">' + al.map(a => card('open-album', 'data-key="' + esc(a.key) + '"', coverEl('al', a.key, 'fill', a.name, a.key) + (MP.pinAlbums.has(a.key) ? '<i class="mp-pinned">' + svg('pinFill', 14) + '</i>' : ''), a.name, a.artist + ' · ' + plural(a.tracks.length, 'track'), 'grid')).join('') + '</div><div class="mp-pad"></div>';
    }
    if (libTab === 'artists') {
      const ar = [...lib.artists.values()].sort((a, b) => (MP.favArtists.has(b.key) - MP.favArtists.has(a.key)) || a.name.localeCompare(b.name));
      return h + '<div class="mp-grid artists">' + ar.map(a => card('open-artist', 'data-key="' + esc(a.key) + '"', coverEl('ar', a.key, 'fill round', a.name, a.key) + (MP.favArtists.has(a.key) ? '<i class="mp-pinned">' + svg('starFill', 14) + '</i>' : ''), a.name, plural(a.albums.size, 'album') + ' · ' + plural(a.tracks.length, 'track'), 'grid artist')).join('') + '</div><div class="mp-pad"></div>';
    }
    const fo = [...lib.folders.values()].sort((a, b) => a.name.localeCompare(b.name));
    if (!fo.length) return h + empty('folder', 'No folder information', 'Folders appear for tracks that keep their original location, such as imported folders or on-device music.');
    return h + '<div class="mp-list">' + fo.map(f => '<div class="mp-row" data-act="open-folder" data-key="' + esc(f.name) + '" role="button" tabindex="0"><span class="mp-folder">' + svg('folder', 22) + '</span><span class="mp-row-copy"><strong>' + esc(f.name.split('/').pop() || f.name) + '</strong><small>' + esc(f.name) + ' · ' + plural(f.tracks.length, 'track') + '</small></span><button type="button" class="mp-ibtn sm" data-act="folder-menu" data-key="' + esc(f.name) + '" aria-label="Folder options">' + svg('more', 20) + '</button></div>').join('') + '</div><div class="mp-pad"></div>';
  }
  function selectionBar() { return ''; }
  function searchTracks() { const q = C.norm(search).split(' ').filter(Boolean); if (!q.length) return []; const lib = MP.lib(), m = new Map(lib.views.map(v => [v.id, v])); return lib.index.filter(x => q.every(w => x.s.includes(w))).map(x => m.get(x.id)); }
  function pageSearch() {
    return '<div class="mp-searchbar">' + svg('search', 20) + '<input id="mpSearch" type="search" placeholder="Songs, artists, albums, playlists, folders" value="' + esc(search) + '" autocomplete="off" aria-label="Search music"></div>' +
      chips('search-scope', [['all', 'All'], ['tracks', 'Songs'], ['albums', 'Albums'], ['artists', 'Artists'], ['playlists', 'Playlists'], ['folders', 'Folders']], searchScope, 's') + '<div id="mpResults">' + searchResults() + '</div>';
  }
  function libSearchSuggestions() { return MP.lib().views.slice(0, 8).map(v => row(v, 'songs')).join('') || empty('search', 'No music yet', 'Import songs to search your library.'); }
  function searchResults() {
    vls.length = 0; const q = C.norm(search); if (!q) { const recent = MP.stats().recent || []; const tracks = recent.map(id => MP.byId(id)).filter(Boolean).slice(0, 8).map(t => MP.V(t)); return '<h4 class="mp-sec">Browse your library</h4>' + (tracks.length ? '<div class="mp-list">' + tracks.map(v => row(v, 'list:recent')).join('') + '</div>' : '<div class="mp-list">' + libSearchSuggestions() + '</div>'); }
    const w = q.split(' ').filter(Boolean), has = s => { const n = C.norm(s); return w.every(x => n.includes(x)); }, lib = MP.lib(), sc = searchScope; let h = '', any = false;
    const tr = sc === 'all' || sc === 'tracks' ? searchTracks() : []; const al = sc === 'all' || sc === 'albums' ? [...lib.albums.values()].filter(a => has(a.name + ' ' + a.artist)) : [];
    const ar = sc === 'all' || sc === 'artists' ? [...lib.artists.values()].filter(a => has(a.name)) : [], pl = sc === 'all' || sc === 'playlists' ? MP.playlists.filter(p => has(p.name + ' ' + (p.description || ''))) : [], fo = sc === 'all' || sc === 'folders' ? [...lib.folders.values()].filter(f => has(f.name)) : [];
    if (ar.length) { any = true; h += '<h4 class="mp-sec">Artists</h4><div class="mp-list">' + ar.slice(0, 8).map(a => '<div class="mp-row" data-act="open-artist" data-key="' + esc(a.key) + '" role="button" tabindex="0">' + coverEl('ar', a.key, 'sm round', a.name, a.key) + '<span class="mp-row-copy"><strong>' + esc(a.name) + '</strong><small>' + plural(a.tracks.length, 'track') + '</small></span></div>').join('') + '</div>'; }
    if (al.length) { any = true; h += '<h4 class="mp-sec">Albums</h4><div class="mp-hs">' + al.slice(0, 20).map(albumCard).join('') + '</div>'; }
    if (pl.length) { any = true; h += '<h4 class="mp-sec">Playlists</h4><div class="mp-hs">' + pl.map(plCard).join('') + '</div>'; }
    if (fo.length) { any = true; h += '<h4 class="mp-sec">Folders</h4><div class="mp-list">' + fo.slice(0, 8).map(f => '<div class="mp-row" data-act="open-folder" data-key="' + esc(f.name) + '" role="button" tabindex="0"><span class="mp-folder">' + svg('folder', 22) + '</span><span class="mp-row-copy"><strong>' + esc(f.name.split('/').pop()) + '</strong><small>' + esc(f.name) + '</small></span></div>').join('') + '</div>'; }
    if (tr.length) { any = true; h += '<h4 class="mp-sec">Songs · ' + tr.length + '</h4>' + vlist('vlSearch', tr, v => row(v, 'search'), 62); }
    return any ? h : empty('search', 'No matches', 'Nothing matched “' + search + '”.');
  }
  function pagePlaylists() {
    const list = C.sortPlaylists(MP.playlists, plSort, id => MP.byId(id));
    let h = '<div class="mp-toolbar"><button type="button" class="mp-btn primary" data-act="new-playlist">' + svg('plus', 18) + 'New playlist</button><span></span><button type="button" class="mp-btn sm" data-act="sort-sheet" data-kind="pl">' + svg('sort', 15) + esc(sortLabel(PL_SORTS, plSort)) + '</button></div>';
    if (!list.length) return h + empty('playlist', 'No playlists yet', 'Create one, or select songs in your library and turn them into a playlist.');
    return h + '<div class="mp-grid">' + list.map(p => card('open-playlist', 'data-id="' + esc(p.id) + '"', coverEl('pl', p.id, 'fill', p.name, p.id) + (p.pinned ? '<i class="mp-pinned">' + svg('pinFill', 14) + '</i>' : ''), p.name, plural(p.trackIds.length, 'song') + ' · ' + C.fmtLong(C.playlistDuration(p, id => MP.byId(id))), 'grid')).join('') + '</div><div class="mp-pad"></div>';
  }
  const pbtn = (act, ctx, icon, label, cls) => '<button type="button" class="mp-btn ' + (cls || '') + '" data-act="' + act + '" data-ctx="' + esc(ctx) + '">' + svg(icon, 16) + label + '</button>';
  const hero = (cover, eyebrow, title, sub, actions) => '<div class="mp-herowrap"><div class="mp-hero">' + cover + '<div class="mp-hero-copy"><span class="mp-eyebrow">' + esc(eyebrow) + '</span><h1>' + esc(title) + '</h1><p>' + sub + '</p></div></div><div class="mp-btnrow center">' + actions + '</div></div>';
  function pageAlbum(key) {
    const a = MP.lib().albums.get(key); if (!a) return empty('album', 'Album not found', ''); const ctx = 'album:' + key;
    return hero(coverEl('al', key, 'xl', a.name, key), 'ALBUM', a.name, esc(a.artist) + (a.year ? ' · ' + a.year : '') + ' · ' + plural(a.tracks.length, 'track') + ' · ' + C.fmtLong(a.dur),
      pbtn('play-ctx', ctx, 'play', 'Play', 'primary') + pbtn('shuffle-ctx', ctx, 'shuffle', 'Shuffle') + btn('pin-album', MP.pinAlbums.has(key) ? 'pinFill' : 'pin', MP.pinAlbums.has(key) ? 'Unpin album' : 'Pin album', 'data-key="' + esc(key) + '"', MP.pinAlbums.has(key) ? 'on' : '') + btn('album-menu', 'more', 'Album options', 'data-key="' + esc(key) + '"')) +
      '<div class="mp-list">' + a.tracks.map(v => row(v, ctx)).join('') + '</div><div class="mp-pad"></div>';
  }
  function pageArtist(key) {
    const a = MP.lib().artists.get(key); if (!a) return empty('user', 'Artist not found', ''); const ctx = 'artist:' + key, albums = [...a.albums].map(k => MP.lib().albums.get(k)).filter(Boolean), st = MP.stats();
    const plays = a.tracks.reduce((s, v) => s + (st.counts.get(v.id) || 0), 0), fav = MP.favArtists.has(key);
    const hist = MP.history.filter(e => C.counted(e) && C.norm(e.a) === key && MP.byId(e.id)).slice(-6).reverse();
    return hero(coverEl('ar', key, 'xl round', a.name, key), 'ARTIST', a.name, plural(albums.length, 'album') + ' · ' + plural(a.tracks.length, 'track') + ' · ' + plural(plays, 'play'),
      pbtn('play-ctx', ctx, 'play', 'Play', 'primary') + pbtn('shuffle-ctx', ctx, 'shuffle', 'Shuffle') + btn('fav-artist', fav ? 'starFill' : 'star', fav ? 'Remove favorite artist' : 'Favorite artist', 'data-key="' + esc(key) + '"', fav ? 'on' : '') + btn('artist-menu', 'more', 'Artist options', 'data-key="' + esc(key) + '"')) +
      '<h4 class="mp-sec">Albums</h4><div class="mp-hs">' + albums.map(albumCard).join('') + '</div>' + (hist.length ? '<h4 class="mp-sec">Listening history</h4><div class="mp-list">' + hist.map(e => '<div class="mp-hist"><span>' + esc(MP.V(MP.byId(e.id)).title) + '</span><small>' + new Date(e.t).toLocaleDateString() + '</small></div>').join('') + '</div>' : '') +
      '<h4 class="mp-sec">Tracks</h4><div class="mp-list">' + a.tracks.map(v => row(v, ctx)).join('') + '</div><div class="mp-pad"></div>';
  }
  function pageFolder(key) {
    const f = MP.lib().folders.get(key); if (!f) return empty('folder', 'Folder not found', ''); const ctx = 'folder:' + key;
    return hero('<span class="mp-cover xl folder">' + svg('folder', 56) + '</span>', 'FOLDER', key.split('/').pop() || key, esc(key) + ' · ' + plural(f.tracks.length, 'track'), pbtn('play-ctx', ctx, 'play', 'Play', 'primary') + pbtn('shuffle-ctx', ctx, 'shuffle', 'Shuffle') + btn('folder-menu', 'more', 'Folder options', 'data-key="' + esc(key) + '"')) + '<div class="mp-list">' + f.tracks.map(v => row(v, ctx)).join('') + '</div><div class="mp-pad"></div>';
  }
  function pagePlaylist(id) {
    const p = MP.plById(id); if (!p) return empty('playlist', 'Playlist not found', ''); const ctx = 'pl:' + id, ids = p.trackIds.filter(x => MP.byId(x));
    const reorder = stack.length && stack[stack.length - 1].edit, eid = esc(id);
    return hero(coverEl('pl', id, 'xl', p.name, id), 'PLAYLIST', p.name, (p.description ? '<span class="mp-desc">' + esc(p.description) + '</span>' : '') + plural(ids.length, 'song') + ' · ' + C.fmtLong(dur(ids)),
      pbtn('play-ctx', ctx, 'play', 'Play', 'primary') + pbtn('shuffle-ctx', ctx, 'shuffle', 'Shuffle') + '<button type="button" class="mp-btn" data-act="pl-add-songs" data-id="' + eid + '">' + svg('plus', 16) + 'Add songs</button>' + btn('pl-reorder', 'grip', reorder ? 'Finish editing' : 'Reorder or remove songs', '', reorder ? 'on' : '') + btn('pl-menu', 'more', 'Playlist options', 'data-id="' + eid + '"')) +
      (reorder ? '<div class="mp-banner"><span>' + svg('grip', 18) + 'Reorder or remove songs</span><button type="button" class="mp-btn sm primary" data-act="pl-reorder">Done</button></div>' : '') +
      (ids.length ? '<div class="mp-list">' + ids.map((tid, i) => { const v = MP.V(MP.byId(tid)); return reorder ? '<div class="mp-row">' + coverEl('t', v.id, 'sm', v.title, v.albumKey) + '<span class="mp-row-copy"><strong>' + esc(v.title) + '</strong><small>' + esc(v.artist) + '</small></span>' + btn('pl-up', 'up', 'Move up', 'data-id="' + eid + '" data-i="' + i + '"', 'sm') + btn('pl-down', 'down', 'Move down', 'data-id="' + eid + '" data-i="' + i + '"', 'sm') + btn('pl-remove', 'x', 'Remove from playlist', 'data-id="' + eid + '" data-tid="' + v.id + '"', 'sm') + '</div>' : row(v, ctx); }).join('') + '</div>' : empty('music', 'This playlist is empty', 'Add songs from your library.', '<div class="mp-btnrow"><button type="button" class="mp-btn primary" data-act="pl-add-songs" data-id="' + eid + '">' + svg('plus', 16) + 'Add songs</button></div>')) + '<div class="mp-pad"></div>';
  }
  function pageSettings() {
    const sw = (k, label, hint) => '<label class="mp-switch row"><span>' + label + (hint ? '<small>' + hint + '</small>' : '') + '</span><input type="checkbox" data-set="' + k + '" ' + (settings[k] ? 'checked' : '') + '><i></i></label>';
    const lk = (act, icon, label, hint, attrs) => '<button type="button" class="mp-opt" data-act="' + act + '" ' + (attrs || '') + '>' + svg(icon, 20) + '<span>' + label + (hint ? '<small>' + hint + '</small>' : '') + '</span>' + svg('back', 16).replace('class="mp-i"', 'class="mp-i chev"') + '</button>';
    const card = (icon, title, desc, inner) => '<section class="mp-setc"><header><i>' + svg(icon, 20) + '</i><div><h3>' + title + '</h3><small>' + desc + '</small></div></header>' + inner + '</section>';
    const ACC = ['#ff6a3d', '#f5b83d', '#34c48a', '#2fb5d6', '#6c7bff', '#b06cff', '#ff5c93', '#e8e2d4'];
    const sysLight = window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches;
    const tile = (k, l) => { const th = k === 'auto' ? (sysLight ? 'light' : 'dark') : k; return '<button type="button" class="mp-prev-tile' + (settings.theme === k ? ' on' : '') + '" data-act="set-theme" data-v="' + k + '" aria-label="' + l + ' theme"><span class="mp-prev" data-theme="' + th + '"><i class="mp-prev-art"></i><b></b><s></s><em>' + svg('play', 12) + '</em></span><span class="mp-prev-l">' + l + '</span></button>'; };
    const lib = MP.lib(), removed = MP.removedCount ? MP.removedCount() : 0, covers = Object.keys(MP.covers).length;
    return '<div class="mp-set">' +
      card('palette', 'Appearance', 'Theme, accent colour and motion', '<div class="mp-prev-row">' + tile('dark', 'Dark') + tile('light', 'Light') + tile('auto', 'Auto') + '</div>' +
        '<div class="mp-swatches">' + ACC.map(c => '<button type="button" class="' + (settings.accent.toLowerCase() === c ? 'on' : '') + '" data-act="set-accent" data-v="' + c + '" style="background:' + c + '" aria-label="Accent ' + c + '"></button>').join('') + '<label class="mp-custom" title="Custom accent"><input type="color" id="mpAccent" value="' + settings.accent + '"><span>Custom</span></label></div>' +
        sw('reduce', 'Reduced animation', 'Stops spinning and moving visuals; playback is unaffected')) +
      card('play', 'Playback', 'Transitions and controls', '<label class="mp-slider"><span>Crossfade <b id="mpXfv">' + (settings.crossfade ? settings.crossfade + ' s' : 'Off') + '</b></span><input type="range" id="mpXf" min="0" max="12" step="1" value="' + settings.crossfade + '"></label>' + sw('gapless', 'Gapless pre-buffering', 'Loads the next track ahead so it starts immediately') + sw('mediaControls', 'Notification & lock-screen controls', 'Music Pro owns the single media session') +
        lk('speed-open', 'gauge', 'Playback speed', settings.speed + '×') + lk('sleep-open', 'timer', 'Sleep timer', MP.sleep.mode ? 'Active' : 'Off')) +
      card('headphones', 'Audio', 'Volume and sound shaping', '<label class="mp-slider"><span>In-app volume</span><input type="range" id="mpVol" class="mp-range" min="0" max="100" value="' + Math.round(settings.volume * 100) + '"></label>' + (MP.audioSupported ? lk('eq-sheet', 'sliders', 'Equalizer', settings.eqOn ? 'On' : 'Off') : '<p class="mp-dim pad">Equalizer unavailable: this device’s audio engine does not expose Web Audio filters.</p>') + lk('format-sheet', 'music', 'Audio format support', 'Checked live against this device')) +
      card('image', 'Artwork', 'Covers and artwork lookup', sw('onlineArt', 'Fetch missing album artwork online', 'Sends artist + album names to the iTunes Search API; strict matches only; never replaces your own covers') + lk('find-art', 'sync', 'Refresh all artwork', plural(MP.missingArtworkAlbums().length, 'album') + ' without artwork') + '<p class="mp-dim pad">' + plural(covers, 'custom cover') + ' saved</p>') +
      card('wave', 'Visualizer', 'Now Playing style', '<div class="mp-seg wrap">' + Viz.MODES.map(m => '<button type="button" class="' + (settings.viz === m.id ? 'on' : '') + '" data-act="viz" data-mode="' + m.id + '">' + svg(m.icon, 16) + m.label + '</button>').join('') + '</div>' + sw('reactive', 'Audio-reactive sound wave', 'Uses the Web Audio analyser. Off = labelled playback-synced animation')) +
      card('library', 'Library', 'Importing, hidden tracks and insights', sw('autoRefresh', 'Automatic library refresh', 'Reads tags, formats and embedded covers in the background') + lk('import-files', 'plus', 'Import audio files') + lk('import-folder', 'folder', 'Import a folder') + (removed ? lk('restore-removed', 'undo', 'Restore removed tracks', plural(removed, 'track') + ' hidden · files were never deleted') : '') + lk('open-dups', 'copy', 'Find duplicate tracks') + lk('open-stats', 'chart', 'Listening insights') + lk('open-history', 'clock', 'Listening history')) +
      card('hdd', 'Storage', 'What Music Pro keeps', '<div class="mp-stats"><div><b>' + lib.views.length + '</b><span>tracks</span></div><div><b>' + lib.albums.size + '</b><span>albums</span></div><div><b>' + lib.artists.size + '</b><span>artists</span></div><div><b>' + MP.playlists.length + '</b><span>playlists</span></div></div><p class="mp-dim pad">Your audio files are never copied or changed. Music Pro only stores your library index, playlists, favorites, edits and covers.</p>' + lk('clear-history', 'trash', 'Clear listening history', 'Library, playlists and favorites are kept')) +
      card('sliders', 'Advanced', 'Diagnostics', lk('diag-sheet', 'warn', 'Diagnostics', MP.diag.length ? plural(MP.diag.length, 'event') + ' recorded' : 'No problems recorded') + lk('reload', 'sync', 'Rescan library')) +
      '</div><div class="mp-pad"></div>';
  }
  function pageHistory() {
    const items = MP.history.filter(C.isReal).slice().reverse().slice(0, 200); const filter = stack[stack.length - 1].f || 'all', now = Date.now(), day = 864e5;
    const ok = e => filter === 'all' || (filter === 'today' && now - e.t < day) || (filter === 'week' && now - e.t < 7 * day) || (filter === 'full' && e.sec >= 60);
    const list = items.filter(ok);
    return chips('hist-filter', [['all', 'All'], ['today', 'Today'], ['week', 'This week'], ['full', 'Listened 1 min+']], filter, 'f') + '<div class="mp-toolbar"><span>' + plural(list.length, 'play') + '</span><button type="button" class="mp-btn sm danger" data-act="clear-history">Clear history</button></div>' +
      (list.length ? '<div class="mp-list">' + list.map(e => { const t = MP.byId(e.id); if (!t) return ''; const v = MP.V(t); return row(v, 'list:recent', { extra: new Date(e.t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' · ' + T(e.sec) }); }).join('') + '</div>' : empty('clock', 'No listening history', 'Songs you play appear here.'));
  }
  function pageStats() {
    const st = MP.stats(), tm = id => MP.byId(id) && MP.V(MP.byId(id)); const tops = [...st.counts.entries()].filter(([id]) => MP.byId(id)).sort((a, b) => b[1] - a[1]).slice(0, 10);
    const bars = (arr, label) => { const mx = Math.max(1, ...arr.map(b => b.sec)); return '<div class="mp-bars">' + arr.map(b => '<div><i style="height:' + Math.max(3, Math.round(b.sec / mx * 100)) + '%"></i><small>' + label(b) + '</small><em>' + (b.sec ? C.fmtLong(b.sec) : '—') + '</em></div>').join('') + '</div>'; };
    const wl = b => new Date(b.start).toLocaleDateString([], { month: 'short', day: 'numeric' }), ml = b => new Date(b.start).toLocaleDateString([], { month: 'short' });
    return '<div class="mp-stat-hero"><span class="mp-eyebrow">TOTAL LISTENING</span><h1>' + (st.total ? C.fmtLong(st.total) : '0 min') + '</h1><p>Measured from real playback on this device since you started using Music Pro' + (Object.keys(MP.legacyPlays).length ? '. Plays carried over from Music v2 are counted in rankings only.' : '.') + '</p></div>' +
      '<h4 class="mp-sec">Listening time by week</h4>' + bars(st.weeks, wl) + '<h4 class="mp-sec">Listening time by month</h4>' + bars(st.months, ml) +
      '<h4 class="mp-sec">Most played songs</h4>' + (tops.length ? '<div class="mp-list">' + tops.map(([id, n], i) => row(tm(id), 'list:recent', { extra: plural(n, 'play') })).join('') + '</div>' : '<p class="mp-dim pad">Play a few songs to see rankings.</p>') +
      '<h4 class="mp-sec">Favourite artists</h4>' + (st.artists.length ? '<div class="mp-list">' + st.artists.slice(0, 6).map((a, i) => '<div class="mp-hist"><span><b>' + (i + 1) + '</b> ' + esc(a.key) + '</span><small>' + plural(a.plays, 'play') + '</small></div>').join('') + '</div>' : '<p class="mp-dim pad">No data yet.</p>') +
      '<h4 class="mp-sec">Favourite albums</h4>' + (st.albums.length ? '<div class="mp-list">' + st.albums.slice(0, 6).map((a, i) => '<div class="mp-hist"><span><b>' + (i + 1) + '</b> ' + esc(a.key) + '</span><small>' + plural(a.plays, 'play') + '</small></div>').join('') + '</div>' : '<p class="mp-dim pad">No data yet.</p>') +
      '<h4 class="mp-sec">Recently discovered</h4>' + (st.discovered.length ? '<div class="mp-hs">' + st.discovered.filter(id => MP.byId(id)).slice(0, 12).map(id => trackCard(tm(id), 'list:discovered')).join('') + '</div>' : '<p class="mp-dim pad">Tracks you play for the first time show up here.</p>') + '<div class="mp-pad"></div>';
  }
  function pageDuplicates() {
    const groups = MP.duplicates(); if (!groups.length) return empty('check', 'No duplicates found', 'Music Pro compares title, artist and duration (and exact file size).');
    return '<p class="mp-dim pad">' + plural(groups.length, 'group') + ' of likely duplicates. Nothing is deleted automatically.</p>' + groups.map(g => '<h4 class="mp-sec">' + esc(g[0].title) + ' — ' + esc(g[0].artist) + '</h4><div class="mp-list">' + g.map(v => row(v, 'search', { extra: v.formatLabel || T(v.duration) })).join('') + '</div>').join('');
  }

  const TITLES = { home: 'Home', library: 'Library', search: 'Search', playlists: 'Playlists', now: 'Now Playing' };
  function renderPage(keepScroll, anim) {
    vls.length = 0;
    /* A detail page whose subject no longer exists (e.g. every track of the album was deleted) is closed instead of showing a dead end. */
    for (let guard = 0; stack.length && guard < 8; guard++) {
      const t0 = stack[stack.length - 1], lb = MP.lib();
      const gone = (t0.type === 'album' && !lb.albums.has(t0.key)) || (t0.type === 'artist' && !lb.artists.has(t0.key)) || (t0.type === 'folder' && !lb.folders.has(t0.key)) || (t0.type === 'playlist' && !MP.plById(t0.key));
      if (!gone) break; stack.pop(); keepScroll = false;
    }
    const top = stack[stack.length - 1]; const key = page + '|' + (top ? top.type + ':' + top.key : '');
    if (!keepScroll) scrollPos[key] = 0; const saved = scrollPos[key] || 0;
    let html, title = TITLES[page];
    if (top) {
      title = { album: 'Album', artist: 'Artist', folder: 'Folder', playlist: 'Playlist', history: 'History', stats: 'Insights', dups: 'Duplicates', settings: 'Settings' }[top.type];
      html = top.type === 'album' ? pageAlbum(top.key) : top.type === 'artist' ? pageArtist(top.key) : top.type === 'folder' ? pageFolder(top.key) : top.type === 'playlist' ? pagePlaylist(top.key) : top.type === 'history' ? pageHistory() : top.type === 'stats' ? pageStats() : top.type === 'settings' ? pageSettings() : pageDuplicates();
    } else html = { home: pageHome, library: pageLibrary, search: pageSearch, playlists: pagePlaylists }[page === 'now' ? 'home' : page]();
    main.innerHTML = html; $('mpTitle').textContent = title;
    $('mpBack').classList.toggle('hidden', !top); $('mpClose').classList.toggle('hidden', !!top || page === 'home');
    $('mpActions').innerHTML = top ? '' : (page === 'home' ? btn('tab', 'search', 'Search', 'data-page="search"') : '') + (page === 'library' ? btn('lib-menu', 'more', 'Library options') : '') + btn('open-settings', 'gear', 'Music Pro settings');
    main.classList.remove('mp-in', 'mp-back'); if (!keepScroll || anim) { void main.offsetWidth; main.classList.add(anim === 'back' ? 'mp-back' : 'mp-in'); }
    observeArt(main); paintVL(true); scroller.scrollTop = saved;
    root.querySelectorAll('.mp-nav [data-page]').forEach(b => b.classList.toggle('on', b.dataset.page === page));
    root.classList.toggle('is-now', page === 'now'); $('mpNow').classList.toggle('open', page === 'now'); syncSel();
  }
  function scheduleRender() { if (scrollBusy) { pendingScrollRender = true; return; } if (renderQueued) return; renderQueued = requestAnimationFrame(() => { renderQueued = 0; if (page === 'now' || sheetOpen && ['pick'].includes(sheetOpen)) { renderMini(); return; } if (document.activeElement && document.activeElement.id === 'mpSearch') { const r = $('mpResults'); if (r) { r.innerHTML = searchResults(); observeArt(r); paintVL(true); } return; } scrollPos[page + '|' + (stack.length ? stack[stack.length - 1].type + ':' + stack[stack.length - 1].key : '')] = scroller.scrollTop; renderPage(true); renderMini(); }); }
  const go = (p, keep) => { if (page === p && !stack.length && !keep) { scroller.scrollTo?.({ top: 0 }); return; } scrollPos[page + '|' + (stack.length ? stack[stack.length - 1].type + ':' + stack[stack.length - 1].key : '')] = scroller.scrollTop; if (page !== 'now') lastPage = page; page = p; if (!keep) stack = []; if (p === 'now') nowRender(true); renderPage(keep); renderMini(); };
  let lastPage = 'home';
  const push = (type, key, extra) => { scrollPos[page + '|' + (stack.length ? stack[stack.length - 1].type + ':' + stack[stack.length - 1].key : '')] = scroller.scrollTop; stack.push(Object.assign({ type, key }, extra || {})); if (page === 'now') page = lastPage; renderPage(false); };
  const back = () => { if (selecting) { exitSelect(); return true; } if (stack.length) { stack.pop(); renderPage(true, 'back'); return true; } if (page === 'now') { go(lastPage || 'home'); return true; } if (page !== 'home') { go('home'); return true; } return false; };

  /* ───────────── mini player + now playing ───────────── */
  let swipeDir = '';
  function renderMini() {
    const m = $('mpMini'), t = MP.byId(MP.cur); if (!t) { m.classList.add('hidden'); m.dataset.id = ''; return; } const v = MP.V(t), pl = MP.playing();
    m.classList.toggle('hidden', page === 'now' || selecting); m.classList.toggle('is-playing', pl);
    const sub = MP.lastError && MP.lastError.id === v.id ? MP.lastError.message : v.artist || 'Unknown artist';
    if (m.dataset.id === String(v.id) && m.firstChild) { const s = m.querySelector('.mp-row-copy small'); if (s) s.textContent = sub; const b = m.querySelector('[data-act="toggle-play"]'); if (b) b.setAttribute('aria-label', pl ? 'Pause' : 'Play'); return; }
    const had = !!m.dataset.id; m.dataset.id = v.id;
    m.innerHTML = '<span class="mp-mini-in' + (had && !reduced() ? ' swap-' + (swipeDir || 'next') : '') + '">' + coverEl('t', v.id, 'xs', v.title, v.albumKey) + '<span class="mp-row-copy"><strong>' + esc(v.title) + '</strong><small>' + esc(sub) + '</small></span></span>' +
      '<button type="button" class="mp-ibtn plain pp" data-act="toggle-play" aria-label="' + (pl ? 'Pause' : 'Play') + '">' + ppIcon(24) + '</button>' + btn('next', 'next', 'Next track', '', 'plain') + '<span class="mp-mini-bar"><i id="mpMiniProg"></i></span>';
    swipeDir = ''; observeArt(m); nowTime();
    const miniCover = m.querySelector('[data-art]'); if (miniCover) hydrate(miniCover);
    artUrlOf('t', v.id).then(u => { if (u && m.dataset.id === String(v.id)) setTint(m, u); });
  }
  /* Mini player gestures: swipe left → next track, right → previous. Taps still open the full player. */
  (() => {
    const m = $('mpMini'); let g = null, moved = false;
    m.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; g = { x: e.clientX, y: e.clientY, dx: 0, t: Date.now() }; moved = false; });
    m.addEventListener('pointermove', e => { if (!g) return; const dx = e.clientX - g.x, dy = e.clientY - g.y; if (!moved && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.4) { moved = true; try { m.setPointerCapture(e.pointerId); } catch (_) {} } if (moved) { g.dx = dx; const i = m.querySelector('.mp-mini-in'); if (i) { i.style.transition = 'none'; i.style.transform = 'translateX(' + Math.max(-90, Math.min(90, dx * .6)) + 'px)'; i.style.opacity = String(1 - Math.min(.6, Math.abs(dx) / 260)); } } });
    const end = () => { if (!g) return; const dx = g.dx; g = null; const i = m.querySelector('.mp-mini-in'); if (i) { i.style.transition = ''; i.style.transform = ''; i.style.opacity = ''; } if (moved && Math.abs(dx) > 60) { swipeDir = dx < 0 ? 'next' : 'prev'; if (dx < 0) MP.next(false); else if (MP.q.cursor > 0) MP.playQueueIndex(MP.q.cursor - 1); else MP.previous(); } setTimeout(() => { moved = false; }, 0); };
    m.addEventListener('pointerup', end); m.addEventListener('pointercancel', end);
    m.addEventListener('click', e => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);
  })();
  const ratio = () => { const d = MP.duration(); return d ? Math.min(1, (MP.curEl().currentTime || 0) / d) : 0; };
  function nowRender(force) {
    const host = $('mpNow'), t = MP.byId(MP.cur) || (MP.q.order.length ? MP.byId(MP.q.order[MP.q.cursor]) : null);
    if (!t) { host.innerHTML = '<div class="mp-now-empty">' + empty('now', 'Nothing playing', 'Pick a song from your library to start.', '<button type="button" class="mp-btn primary" data-act="tab" data-page="library">Open library</button>') + '</div>'; nowKey = ''; if (vizCtl) { vizCtl.destroy(); vizCtl = null; } return; }
    const v = MP.V(t), key = v.id + '|' + v.title + '|' + v.artist; if (!force && key === nowKey && host.querySelector('.mp-stage')) { nowUpdate(); return; }
    const same = key === nowKey; nowKey = key;
    host.innerHTML = '<div class="mp-now-bg" id="mpNowBg"></div><div class="mp-now-inner">' +
      '<div class="mp-now-head">' + btn('tab', 'down', 'Close player', 'data-page="' + lastPage + '"') + '<div><span class="mp-eyebrow">PLAYING FROM</span><strong>' + esc(MP.queueCtx || 'Your library') + '</strong></div>' + btn('track-menu', 'more', 'Track options', 'data-id="' + v.id + '" data-ctx="queue"') + '</div>' +
      '<div class="mp-stage" id="mpStage"></div>' +
      '<div class="mp-vizpick" role="tablist" aria-label="Player style" style="--vi:' + Math.max(0, Viz.MODES.findIndex(m => m.id === settings.viz)) + '">' + Viz.MODES.map(m => '<button type="button" role="tab" class="' + (settings.viz === m.id ? 'on' : '') + '" data-act="viz" data-mode="' + m.id + '" aria-selected="' + (settings.viz === m.id) + '">' + svg(m.icon, 18) + '<span>' + m.label + '</span></button>').join('') + '</div>' +
      '<div class="mp-now-meta"><div class="mp-now-copy"><h2>' + esc(v.title) + '</h2><p data-act="goto-artist" data-key="' + esc(C.norm(v.artist || 'Unknown artist')) + '">' + esc(v.artist || 'Unknown artist') + (v.album ? ' · ' + esc(v.album) : '') + '</p><small id="mpNowErr" class="mp-err"></small></div>' + btn('like', MP.favs.has(v.id) ? 'heartFill' : 'heart', 'Favorite', 'data-id="' + v.id + '" id="mpLike"', 'mp-heart' + (MP.favs.has(v.id) ? ' on' : ''), 28) + '</div>' +
      '<div class="mp-seek"><input id="mpSeek" type="range" min="0" max="1000" value="0" aria-label="Seek"><div class="mp-times"><span id="mpCur">0:00</span><span id="mpDur">0:00</span></div></div>' +
      '<div class="mp-ctl"><button type="button" class="mp-ibtn" id="mpShuf" data-act="shuffle" aria-label="Shuffle">' + svg('shuffle', 22) + '</button>' + btn('prev', 'prev', 'Previous track', '', 'big', 30) + '<button type="button" class="mp-play" id="mpPlay" data-act="toggle-play" aria-label="Play">' + ppIcon(34) + '<i class="mp-spin"></i></button>' + btn('next', 'next', 'Next track', '', 'big', 30) + '<button type="button" class="mp-ibtn" id="mpRep" data-act="repeat" aria-label="Repeat"></button></div>' +
      '<div class="mp-extras">' + btn('queue', 'queue', 'Queue', '') + '<button type="button" class="mp-ibtn txt" id="mpSpeedBtn" data-act="speed-sheet" aria-label="Playback speed"></button>' + '<button type="button" class="mp-ibtn" id="mpSleepBtn" data-act="sleep-sheet" aria-label="Sleep timer">' + svg('timer', 22) + '<em class="mp-badge hidden" id="mpSleepBadge"></em></button>' + btn('add-current', 'playlist', 'Add to playlist', 'data-id="' + v.id + '"') + btn('now-volume', 'volume', 'Volume', '') + '</div></div>';
    MP.getArt(v).then(async a => { let u = a.kind === 'generated' ? (await MP.nativeArt(t)) || a.url : a.url; if (!$('mpNow').isConnected || nowKey !== key) return; $('mpNowBg').style.backgroundImage = 'url("' + u + '")'; tint(u); mountViz(v, u); });
    mountViz(v, C.generatedArt(v.albumKey + v.id, v.title, v.artist)); nowUpdate(true);
  }
  function tint(u) { setTint($('mpNow'), u); }
  const vizApi = () => ({ playing: () => MP.playing(), progress: ratio, duration: () => MP.duration(), seek: s => MP.seek(Number(s)), reduced, levels: n => (settings.viz === 'wave' && settings.reactive ? MP.levels(n) : null), hasAnalyser: () => settings.reactive && MP.hasAnalyser(), seed: () => Number(MP.cur) || 0 });
  /* Re-mounting only rebuilds the stage DOM: audio, queue and position are never touched. */
  function mountViz(v, art) { const st = $('mpStage'); if (!st) return; if (vizCtl) vizCtl.destroy(); vizCtl = Viz.mount(st, settings.viz, v, art, vizApi()); }
  function nowUpdate(initial) {
    if (!$('mpPlay')) return; const pl = MP.playing(), loading = MP.loadingId != null;
    $('mpPlay').classList.toggle('loading', loading); $('mpPlay').setAttribute('aria-label', pl ? 'Pause' : 'Play');
    $('mpShuf').classList.toggle('on', !!settings.shuffle); $('mpShuf').setAttribute('aria-pressed', String(!!settings.shuffle));
    $('mpRep').innerHTML = svg(settings.repeat === 'one' ? 'repeatOne' : 'repeat', 22); $('mpRep').classList.toggle('on', settings.repeat !== 'off'); $('mpRep').setAttribute('aria-label', 'Repeat: ' + settings.repeat);
    $('mpSpeedBtn').textContent = settings.speed === 1 ? '1×' : settings.speed + '×'; $('mpNow').classList.toggle('is-playing', pl);
    const e = MP.lastError; $('mpNowErr').textContent = e && e.id === MP.cur ? e.message : ''; sleepBadge();
    if (vizCtl) vizCtl.update(); nowTime();
  }
  function nowTime() {
    const el = MP.curEl(), d = MP.duration(), c = el.currentTime || 0;
    if ($('mpCur')) { if (!seeking) { $('mpSeek').value = d ? Math.round(c / d * 1000) : 0; $('mpSeek').style.setProperty('--p', (d ? c / d * 100 : 0) + '%'); } $('mpCur').textContent = T(seeking ? $('mpSeek').value / 1000 * d : c); $('mpDur').textContent = T(d); }
    const mp = $('mpMiniProg'); if (mp) mp.style.transform = 'scaleX(' + (d ? Math.min(1, c / d) : 0) + ')'; if (vizCtl && !seeking) vizCtl.update();
  }
  const sleepBadge = () => { const b = $('mpSleepBadge'); if (!b) return; const s = MP.sleep, txt = s.mode === -1 ? 'End' : s.mode > 0 ? Math.max(1, Math.ceil((s.endsAt - Date.now()) / 60000)) + 'm' : ''; b.textContent = txt; b.classList.toggle('hidden', !txt); };

  /* ───────────── sheets ───────────── */
  /* ───────────── sheets & dialogs ───────────── */
  function openSheet(html, kind, head) {
    sheetOpen = kind || true; const sh = $('mpSheet');
    sh.innerHTML = '<div class="mp-sheet-grab" aria-hidden="true"></div>' + (head ? '<div class="mp-sheet-fixed">' + head + '</div>' : '') + '<div class="mp-sheet-body">' + html + '</div>';
    sh.style.transform = ''; sh.classList.remove('drag'); $('mpSheetHost').classList.add('open'); $('mpSheetHost').setAttribute('aria-hidden', 'false'); observeArt(sh);
  }
  function closeSheet() { sheetOpen = false; $('mpSheetHost').classList.remove('open'); $('mpSheetHost').setAttribute('aria-hidden', 'true'); crop = null; }
  const sheetHead = (t, s) => '<div class="mp-sheet-head"><div><h3>' + esc(t) + '</h3>' + (s ? '<small>' + esc(s) + '</small>' : '') + '</div>' + btn('close-sheet', 'x', 'Close', '', 'sm') + '</div>';
  const opt = (act, icon, label, attrs, cls) => '<button type="button" class="mp-opt ' + (cls || '') + '" data-act="' + act + '" ' + (attrs || '') + '>' + svg(icon, 20) + '<span>' + label + '</span></button>';
  /* Reusable premium action sheet: contextual header, quick actions, grouped rows, optional danger zone. */
  const asItem = a => '<button type="button" class="mp-as-item' + (a.danger ? ' danger' : '') + (a.on ? ' on' : '') + '" data-act="' + a.act + '" ' + (a.attrs || '') + '><i class="mp-as-ic">' + svg(a.icon, 19) + '</i><span>' + a.label + (a.sub ? '<small>' + esc(a.sub) + '</small>' : '') + '</span>' + (a.on ? '<em class="mp-as-tick">' + svg('check', 16) + '</em>' : '') + '</button>';
  function actionSheet(o) {
    const head = '<div class="mp-as-head">' + (o.cover || '') + '<div><h3>' + esc(o.title) + '</h3>' + (o.sub ? '<small>' + esc(o.sub) + '</small>' : '') + '</div>' + btn('close-sheet', 'x', 'Close', '', 'sm') + '</div>';
    const quick = o.quick && o.quick.length ? '<div class="mp-as-quick n' + o.quick.length + '">' + o.quick.map(q => '<button type="button" class="mp-as-q' + (q.on ? ' on' : '') + '" data-act="' + q.act + '" ' + (q.attrs || '') + '><i>' + svg(q.icon, 20) + '</i><span>' + q.label + '</span></button>').join('') + '</div>' : '';
    const groups = (o.groups || []).filter(g => g.items.length).map(g => '<section class="mp-as-group"><h4 class="mp-as-title' + (g.danger ? ' danger' : '') + '">' + esc(g.title || '') + '</h4><div class="mp-as-list' + (g.danger ? ' danger' : '') + '">' + g.items.map(asItem).join('') + '</div></section>').join('');
    openSheet(quick + groups, o.kind || 'menu', head);
  }
  /* Centered confirmation dialog (used for every destructive action). */
  let dialogOpen = false, dlgConfirm = null;
  function openDialog(o) {
    dialogOpen = true; dlgConfirm = o.onConfirm || null;
    $('mpDlg').innerHTML = '<i class="mp-dlg-ic' + (o.danger === false ? '' : ' danger') + '">' + svg(o.icon || 'warn', 26) + '</i><h3>' + esc(o.title) + '</h3><p>' + esc(o.text) + '</p>' + (o.note ? '<p class="mp-dlg-note">' + esc(o.note) + '</p>' : '') +
      '<div class="mp-dlg-btns">' + (o.hideCancel ? '' : '<button type="button" class="mp-btn" data-act="dlg-cancel">' + esc(o.cancel || 'Cancel') + '</button>') + '<button type="button" class="mp-btn ' + (o.danger === false ? 'primary' : 'solid-danger') + '" data-act="dlg-ok">' + esc(o.confirm || 'OK') + '</button></div>';
    $('mpDlgHost').classList.add('open'); $('mpDlgHost').setAttribute('aria-hidden', 'false');
  }
  function closeDialog() { dialogOpen = false; dlgConfirm = null; $('mpDlgHost').classList.remove('open'); $('mpDlgHost').setAttribute('aria-hidden', 'true'); }
  const confirmSheet = (title, text, label, fn) => openDialog({ icon: 'warn', title, text, confirm: label, onConfirm: fn });

  /* ───────────── remove / delete flows ───────────── */
  const trackWord = ids => ids.length === 1 ? '“' + (MP.byId(ids[0]) ? MP.V(MP.byId(ids[0])).title : 'this track') + '”' : plural(ids.length, 'track');
  const liveIds = ids => [...new Set((ids || []).map(Number))].filter(id => MP.byId(id));
  function confirmRemove(ids0, label) {
    const ids = liveIds(ids0); if (!ids.length) return; const many = ids.length > 1, what = label || trackWord(ids);
    openDialog({ icon: 'libRemove', title: many ? 'Remove ' + ids.length + ' tracks from library?' : 'Remove from library?', danger: false, confirm: 'Remove from library',
      text: what + (many ? ' will be hidden from Music Pro and taken out of your playlists, favorites, history and queue.' : ' will be hidden from Music Pro and taken out of your playlists, favorites, history and queue.') + ' ' + (many ? 'The audio files stay on your device — nothing is deleted.' : 'The audio file stays on your device — nothing is deleted.'),
      note: (ids.includes(Number(MP.cur)) ? 'The track that is playing now will be skipped. ' : '') + 'You can bring removed tracks back from Settings → Library.',
      onConfirm: async () => { const r = await MP.removeFromLibrary(ids); exitSelect(); MP.toast(plural(r.removed.length, 'track') + ' removed from library · files kept'); } });
  }
  function confirmDelete(ids0, label) {
    const ids = liveIds(ids0); if (!ids.length) return; const many = ids.length > 1, what = label || trackWord(ids);
    const bytes = ids.reduce((s, id) => s + (Number(MP.byId(id).fileSize) || 0), 0), size = bytes ? ' (' + (bytes / 1048576).toFixed(bytes > 1e8 ? 0 : 1) + ' MB)' : '';
    if (!MP.canDeleteFiles()) { openDialog({ icon: 'warn', title: 'Can’t delete files here', danger: false, confirm: 'Remove from library', text: 'This version of Music Pro can’t delete audio files from this device. You can still remove ' + what + ' from the Music Pro library — the file' + (many ? 's stay' : ' stays') + ' where ' + (many ? 'they are' : 'it is') + '.', onConfirm: async () => { const r = await MP.removeFromLibrary(ids); exitSelect(); MP.toast(plural(r.removed.length, 'track') + ' removed from library · files kept'); } }); return; }
    openDialog({ icon: 'trash', title: many ? 'Delete ' + ids.length + ' tracks?' : 'Delete track?', confirm: many ? 'Delete files' : 'Delete file',
      text: 'This will permanently delete ' + (many ? 'the ' + ids.length + ' selected audio files' : 'the selected audio file') + size + ' from your device. This can’t be undone.',
      note: 'They’ll also disappear from your playlists, favorites and queue.' + (ids.includes(Number(MP.cur)) ? ' The track that is playing now will be skipped.' : '') + ' Android may ask you to confirm once more.',
      onConfirm: async () => { MP.toast('Deleting…', 'loading'); const r = await MP.deleteFiles(ids); exitSelect(); reportDelete(r); } });
  }
  function reportDelete(r) {
    if (r.unsupported) MP.toast('Deleting files isn’t available on this device. Use “Remove from library” instead.', 'warning');
    else if (!r.deleted.length) MP.toast(r.cancelled ? 'Delete cancelled — no files were deleted.' : 'Couldn’t delete ' + (r.requested > 1 ? 'those files' : 'that file') + (r.error ? ': ' + r.error : '. Android did not allow it.'), r.cancelled ? 'info' : 'error');
    else if (r.failed.length) MP.toast('Deleted ' + r.deleted.length + ' of ' + r.requested + ' tracks. ' + r.failed.length + ' couldn’t be deleted' + (r.error ? ': ' + r.error : '.'), 'warning');
    else MP.toast(r.deleted.length === 1 ? 'Track deleted' : r.deleted.length + ' tracks deleted');
  }

  /* ───────────── selection mode ───────────── */
  function scopeIds() {
    const top = stack[stack.length - 1];
    if (top) return ['album', 'artist', 'folder'].includes(top.type) ? ctxIds(top.type + ':' + top.key) : top.type === 'playlist' ? ctxIds('pl:' + top.key) : [];
    if (page === 'library' && libTab === 'tracks') return filtered(libFilter, trackSort).map(v => v.id);
    if (page === 'search') return searchTracks().map(v => v.id);
    return [];
  }
  const selIds = () => { const sc = scopeIds().filter(id => selection.has(id)); const rest = [...selection].filter(id => !sc.includes(id) && MP.byId(id)); return sc.concat(rest); };
  function syncSel() {
    root.classList.toggle('is-selecting', selecting); $('mpSelHead').classList.toggle('hidden', !selecting); $('mpSelBar').classList.toggle('hidden', !selecting);
    if (selecting) { const n = selection.size, total = scopeIds().length; $('mpSelCount').textContent = n ? plural(n, 'song') + ' selected' : 'Select songs'; $('mpSelAll').disabled = !total || n >= total; $('mpSelNone').disabled = !n; $('mpSelBar').querySelectorAll('[data-need]').forEach(b => { b.disabled = !n; }); }
    renderMini();
  }
  function exitSelect() { if (!selecting && !selection.size) return; selecting = false; selection.clear(); renderPage(true); }
  function startSelect(id) {
    const supported = !!stack.length ? ['album', 'artist', 'folder', 'playlist'].includes(stack[stack.length - 1].type) : (page === 'library' && libTab === 'tracks') || page === 'search';
    selecting = true; if (id != null) selection.add(Number(id));
    if (!supported) { libTab = 'tracks'; ls.set('libTab', libTab); stack = []; go('library'); }
    renderPage(true);
  }
  function paintSelRow(el) { const id = Number(el.dataset.id), on = selection.has(id); el.classList.toggle('sel', on); const c = el.querySelector('.mp-check'); if (c) c.innerHTML = on ? svg('check', 16) : ''; syncSel(); }

  /* ───────────── menus ───────────── */
  function trackMenu(id, ctx) {
    const t = MP.byId(id); if (!t) return; const v = MP.V(t), a = 'data-id="' + id + '" data-ctx="' + esc(ctx || '') + '"', fav = MP.favs.has(v.id);
    const [ck, ...cr] = String(ctx || '').split(':'), plId = ck === 'pl' ? cr.join(':') : '', pl = plId && MP.plById(plId);
    actionSheet({ cover: coverEl('t', v.id, 'md', v.title, v.albumKey), title: v.title, sub: [v.artist || 'Unknown artist', v.album].filter(Boolean).join(' · '),
      quick: [{ act: 'play-next', icon: 'playNext', label: 'Play next', attrs: a }, { act: 'add-queue', icon: 'queue', label: 'Add to queue', attrs: a }, { act: 'add-current', icon: 'playlist', label: 'Playlist', attrs: a }, { act: 'like', icon: fav ? 'heartFill' : 'heart', label: fav ? 'Favorited' : 'Favorite', attrs: a, on: fav }],
      groups: [
        { title: 'Playlist', items: pl ? [{ act: 'pl-remove-track', icon: 'libRemove', label: 'Remove from this playlist', sub: pl.name + ' · the file is not deleted', attrs: 'data-id="' + esc(plId) + '" data-tid="' + v.id + '"' }] : [] },
        { title: 'Explore', items: [v.album && { act: 'goto-album', icon: 'album', label: 'Go to album', sub: v.album, attrs: 'data-key="' + esc(v.albumKey) + '"' }, v.artist && { act: 'goto-artist', icon: 'user', label: 'Go to artist', sub: v.artist, attrs: 'data-key="' + esc(C.norm(v.artist)) + '"' }].filter(Boolean) },
        { title: 'Manage', items: [{ act: 'edit-track', icon: 'edit', label: 'Edit track information', attrs: a }, { act: 'cover-track', icon: 'image', label: 'Change artwork', attrs: a }, { act: 'refresh-track-art', icon: 'sync', label: 'Refresh artwork', attrs: a }, { act: 'track-info', icon: 'info', label: 'File and format details', attrs: a }, window.MusicV2Standalone && { act: 'share-track', icon: 'share', label: 'Share audio file', attrs: a }, { act: 'start-select', icon: 'selectAll', label: 'Select songs', attrs: a }].filter(Boolean) },
        { title: 'Danger zone', danger: true, items: [{ act: 'lib-remove', icon: 'libRemove', label: 'Remove from library', sub: 'Hide it in Music Pro · the file stays on your device', danger: true, attrs: a }, { act: 'lib-delete', icon: 'trash', label: 'Delete track', sub: 'Permanently delete the audio file', danger: true, attrs: a }] }
      ] });
  }
  const idsAttr = ids => 'data-ids="' + ids.join(',') + '"';
  const bulkQuick = ids => [{ act: 'bulk-next', icon: 'playNext', label: 'Play next', attrs: idsAttr(ids) }, { act: 'bulk-queue', icon: 'queue', label: 'Add to queue', attrs: idsAttr(ids) }, { act: 'bulk-playlist', icon: 'playlist', label: 'Playlist', attrs: idsAttr(ids) }];
  const dangerGroup = (ids, label) => ({ title: 'Danger zone', danger: true, items: [{ act: 'bulk-remove', icon: 'libRemove', label: 'Remove from library', sub: 'Files stay on your device', danger: true, attrs: idsAttr(ids) + ' data-label="' + esc(label) + '"' }, { act: 'bulk-delete', icon: 'trash', label: 'Delete tracks', sub: 'Permanently delete the audio files', danger: true, attrs: idsAttr(ids) + ' data-label="' + esc(label) + '"' }] });
  function albumMenu(key) {
    const a = MP.lib().albums.get(key); if (!a) return; const k = 'data-key="' + esc(key) + '"', ids = a.tracks.map(v => v.id), pinned = MP.pinAlbums.has(key);
    actionSheet({ cover: coverEl('al', key, 'md', a.name, key), title: a.name, sub: a.artist + ' · ' + plural(ids.length, 'track'),
      quick: bulkQuick(ids).concat([{ act: 'pin-album', icon: pinned ? 'pinFill' : 'pin', label: pinned ? 'Pinned' : 'Pin', attrs: k + ' data-close="1"', on: pinned }]),
      groups: [{ title: 'Manage', items: [{ act: 'edit-album', icon: 'edit', label: 'Edit album information', attrs: k }, { act: 'cover-album', icon: 'image', label: 'Change album cover', attrs: k }, MP.covers['al:' + key] && { act: 'cover-album-remove', icon: 'x', label: 'Remove custom cover', attrs: k }, { act: 'refresh-album-art', icon: 'sync', label: 'Refresh artwork', attrs: k }, { act: 'start-select', icon: 'selectAll', label: 'Select songs' }].filter(Boolean) }, dangerGroup(ids, a.name)] });
  }
  function artistMenu(key) {
    const a = MP.lib().artists.get(key); if (!a) return; const ids = a.tracks.map(v => v.id), fav = MP.favArtists.has(key);
    actionSheet({ cover: coverEl('ar', key, 'md round', a.name, key), title: a.name, sub: plural(a.albums.size, 'album') + ' · ' + plural(ids.length, 'track'),
      quick: bulkQuick(ids).concat([{ act: 'fav-artist', icon: fav ? 'starFill' : 'star', label: fav ? 'Favorited' : 'Favorite', attrs: 'data-key="' + esc(key) + '" data-close="1"', on: fav }]),
      groups: [{ title: 'Manage', items: [{ act: 'start-select', icon: 'selectAll', label: 'Select songs' }] }, dangerGroup(ids, a.name)] });
  }
  function folderMenu(key) {
    const f = MP.lib().folders.get(key); if (!f) return; const ids = f.tracks.map(v => v.id);
    actionSheet({ cover: '<span class="mp-cover md folder">' + svg('folder', 26) + '</span>', title: key.split('/').pop() || key, sub: plural(ids.length, 'track') + ' · ' + key,
      quick: bulkQuick(ids).concat([{ act: 'bulk-play', icon: 'play', label: 'Play', attrs: idsAttr(ids) }]),
      groups: [{ title: 'Manage', items: [{ act: 'open-folder', icon: 'folder', label: 'Open folder', attrs: 'data-key="' + esc(key) + '" data-close="1"' }] }, dangerGroup(ids, key.split('/').pop() || key)] });
  }
  function plMenu(id) {
    const p = MP.plById(id); if (!p) return; const a = 'data-id="' + esc(id) + '"', ids = p.trackIds.filter(x => MP.byId(x)), editing = stack.length && stack[stack.length - 1].edit;
    actionSheet({ cover: coverEl('pl', id, 'md', p.name, id), title: p.name, sub: plural(ids.length, 'song') + ' · ' + C.fmtLong(dur(ids)),
      quick: bulkQuick(ids).concat([{ act: 'pl-pin', icon: p.pinned ? 'pinFill' : 'pin', label: p.pinned ? 'Pinned' : 'Pin', attrs: a, on: !!p.pinned }]),
      groups: [
        { title: 'Edit playlist', items: [{ act: 'pl-rename', icon: 'edit', label: 'Rename playlist', attrs: a }, { act: 'pl-desc', icon: 'copy', label: 'Edit description', sub: p.description ? p.description.slice(0, 48) : 'Add a short note', attrs: a }, { act: 'pl-cover', icon: 'image', label: 'Change cover artwork', attrs: a }, MP.covers['pl:' + id] && { act: 'pl-cover-remove', icon: 'x', label: 'Remove custom cover', attrs: a }].filter(Boolean) },
        { title: 'Songs', items: [{ act: 'pl-add-songs', icon: 'plus', label: 'Add songs', attrs: a }, { act: 'pl-reorder', icon: 'grip', label: editing ? 'Finish editing songs' : 'Reorder songs', attrs: a + ' data-close="1"' }, { act: 'pl-reorder', icon: 'libRemove', label: 'Remove songs', sub: 'Songs stay in your library', attrs: a + ' data-close="1"' }, { act: 'pl-dup', icon: 'copy', label: 'Duplicate playlist', attrs: a }] },
        { title: 'Danger zone', danger: true, items: [{ act: 'pl-delete', icon: 'trash', label: 'Delete playlist', sub: 'Your audio files are never deleted', danger: true, attrs: a }] }
      ] });
  }
  function libMenu() {
    actionSheet({ title: 'Library', sub: plural(MP.lib().views.length, 'track') + ' · ' + plural(MP.lib().albums.size, 'album'),
      groups: [{ title: 'View', items: [{ act: 'sort-sheet', icon: 'sort', label: 'Sort tracks', sub: sortLabel(TRACK_SORTS, trackSort), attrs: 'data-kind="tr"' }, { act: 'start-select', icon: 'selectAll', label: 'Select songs' }] },
        { title: 'Add music', items: [{ act: 'import-files', icon: 'plus', label: 'Import audio files' }, { act: 'import-folder', icon: 'folder', label: 'Import a folder' }, { act: 'find-art', icon: 'image', label: 'Find missing artwork' }, { act: 'reload', icon: 'sync', label: 'Rescan library' }] }] });
  }
  function sortSheet(kind) {
    const list = kind === 'pl' ? PL_SORTS : TRACK_SORTS, cur = kind === 'pl' ? plSort : trackSort;
    actionSheet({ title: 'Sort by', sub: kind === 'pl' ? 'Playlists' : 'Tracks', groups: [{ items: list.map(([k, l]) => ({ act: 'set-sort', icon: k === cur ? 'check' : 'sort', label: l, on: k === cur, attrs: 'data-kind="' + kind + '" data-v="' + k + '"' })) }] });
  }
  function trackInfo(id) {
    const t = MP.byId(id), v = MP.V(t), m = MP.meta[id] || {}, pb = m.f ? C.playability(m.f, s => MP.curEl().canPlayType(s)) : { status: 'unknown', reason: 'Not analysed yet — play the track or run a library refresh.' };
    const r = (k, val) => val ? '<div class="mp-kv"><span>' + k + '</span><b>' + esc(val) + '</b></div>' : '';
    openSheet(sheetHead('File details', v.title) + '<div class="mp-info">' + r('Detected format', m.fl ? m.fl + (m.note ? ' — ' + m.note : '') : '') + r('Detected from', m.src === 'bytes' ? 'file header bytes' : m.src === 'hint' ? 'MIME / extension (header not recognised)' : '') + r('Device decoder', pb.status + ' — ' + pb.reason) + r('Playback check', MP.verified[id] === 'ok' ? 'Played successfully this session' : MP.verified[id] || 'Not played this session') + r('File', t.fileName) + r('Stored MIME', t.mimeType) + r('Size', t.fileSize ? (t.fileSize / 1048576).toFixed(2) + ' MB' : '') + r('Location', t.storedLocation) + r('Folder', v.folder) + r('Album', v.album) + r('Year', v.year) + r('Genre', v.genre) + r('Embedded artwork', m.art === 'emb' ? 'Yes' : m.art === 'none' ? 'None' : '') + '</div><p class="mp-dim pad">The original file is never modified, renamed or converted.</p>');
  }
  function playlistPicker(ids, title) {
    const pls = C.sortPlaylists(MP.playlists, 'recent'); const a = 'data-ids="' + ids.join(',') + '"';
    openSheet(sheetHead(title || 'Add to playlist', plural(ids.length, 'song')) + '<div class="mp-opts"><button type="button" class="mp-opt accent" data-act="new-playlist-with" ' + a + '>' + svg('plus', 20) + '<span>New playlist…</span></button>' + pls.map(p => '<button type="button" class="mp-opt" data-act="add-to-pl" data-id="' + esc(p.id) + '" ' + a + '>' + coverEl('pl', p.id, 'xs', p.name, p.id) + '<span>' + esc(p.name) + '<small>' + plural(p.trackIds.length, 'song') + '</small></span>' + (ids.length === 1 && p.trackIds.includes(ids[0]) ? svg('check', 18) : '') + '</button>').join('') + '</div>');
  }
  function nameDialog(title, fields, actAttr, label) {
    openSheet(sheetHead(title) + '<form class="mp-form" data-form="' + actAttr + '">' + fields.map(f => '<label>' + esc(f.label) + (f.area ? '<textarea name="' + f.name + '" rows="3" maxlength="300">' + esc(f.value || '') + '</textarea>' : '<input name="' + f.name + '" value="' + esc(f.value || '') + '" maxlength="' + (f.max || 80) + '" ' + (f.req ? 'required' : '') + ' autocomplete="off">') + '</label>').join('') + '<div class="mp-btnrow"><button type="button" class="mp-btn" data-act="close-sheet">Cancel</button><button type="submit" class="mp-btn primary">' + esc(label || 'Save') + '</button></div></form>', 'form');
    setTimeout(() => $('mpSheet').querySelector('input,textarea')?.focus(), 60);
  }
  function queueSheet() {
    const q = MP.q; const items = q.order.map((id, i) => { const t = MP.byId(id); if (!t) return ''; const v = MP.V(t), cur = i === q.cursor; return '<div class="mp-row q' + (cur ? ' cur' : '') + '" data-act="q-play" data-i="' + i + '" role="button" tabindex="0">' + coverEl('t', id, 'xs', v.title, v.albumKey) + '<span class="mp-row-copy"><strong>' + esc(v.title) + '</strong><small>' + esc(v.artist) + '</small></span>' + btn('q-up', 'up', 'Move up', 'data-i="' + i + '"', 'sm') + btn('q-down', 'down', 'Move down', 'data-i="' + i + '"', 'sm') + btn('q-remove', 'x', 'Remove from queue', 'data-i="' + i + '"', 'sm') + '</div>'; }).join('');
    openSheet(sheetHead('Queue', plural(q.order.length, 'song') + (settings.shuffle ? ' · shuffled' : '') + ' · ' + (MP.queueCtx || 'Library')) + '<div class="mp-btnrow pad"><button type="button" class="mp-btn sm" data-act="q-clear">Clear upcoming</button><button type="button" class="mp-btn sm" data-act="q-save">Save as playlist</button><button type="button" class="mp-btn sm" data-act="q-history">Queue history</button></div><div class="mp-list q">' + (items || '<p class="mp-dim pad">The queue is empty.</p>') + '</div>', 'queue');
    const cur = $('mpSheet').querySelector('.cur'); cur && cur.scrollIntoView?.({ block: 'center' });
  }
  const refreshQueueSheet = () => { if (sheetOpen === 'queue') { const bd = () => $('mpSheet').querySelector('.mp-sheet-body'), st = bd() ? bd().scrollTop : 0; queueSheet(); if (bd()) bd().scrollTop = st; } };
  function sleepSheet() { openSheet(sheetHead('Sleep timer', 'Music fades out over the last 12 seconds') + '<div class="mp-opts">' + [15, 30, 45, 60, 90].map(m => opt('set-sleep', 'timer', m + ' minutes', 'data-m="' + m + '"')).join('') + opt('set-sleep', 'check', 'End of this track', 'data-m="-1"') + (MP.sleep.mode ? opt('set-sleep', 'x', 'Turn off timer', 'data-m="0"', 'danger') : '') + '</div>'); }
  function speedSheet() { openSheet(sheetHead('Playback speed') + '<div class="mp-opts">' + [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map(s => '<button type="button" class="mp-opt' + (s === settings.speed ? ' on' : '') + '" data-act="set-speed" data-v="' + s + '">' + svg('gauge', 20) + '<span>' + s + '×' + (s === 1 ? ' · Normal' : '') + '</span>' + (s === settings.speed ? svg('check', 18) : '') + '</button>').join('') + '</div>'); }
  function volumeSheet() { openSheet(sheetHead('Volume') + '<div class="mp-pad"><input type="range" id="mpVol" class="mp-range" min="0" max="100" value="' + Math.round(settings.volume * 100) + '" aria-label="Volume"><p class="mp-dim">Volume follows the system media volume on Android; this is the in-app level.</p></div>'); }
  function eqSheet() {
    openSheet(sheetHead('Equalizer', 'Real Web Audio filters on the playing stream') + '<div class="mp-pad"><label class="mp-switch row"><span>Enable equalizer</span><input type="checkbox" id="mpEqOn" ' + (settings.eqOn ? 'checked' : '') + '><i></i></label><div class="mp-eqpanel">' + MP.EQ_BANDS.map((f, i) => '<div><input type="range" orient="vertical" class="mp-eqr" data-eq="' + i + '" min="-12" max="12" step="1" value="' + (settings.eq[i] || 0) + '" aria-label="' + f + ' Hz"><small>' + (f >= 1000 ? f / 1000 + 'k' : f) + '</small></div>').join('') + '</div><button type="button" class="mp-btn sm" data-act="eq-reset">Reset to flat</button></div>');
  }
  function formatSheet() {
    const rep = MP.formatReport(); const cls = { supported: 'ok', maybe: 'maybe', unsupported: 'no' };
    openSheet(sheetHead('Audio format support', 'Probed live against this device’s decoder') + '<div class="mp-info">' + rep.map(r => '<div class="mp-kv"><span>' + esc(r.label) + '</span><b class="mp-st ' + cls[r.status] + '">' + (r.status === 'supported' ? 'Supported' : r.status === 'maybe' ? 'Possible' : 'Not supported') + '</b></div>').join('') + '</div><p class="mp-dim pad">Support is confirmed from the file’s real header bytes and the device decoder — never from the file extension. Files in unsupported formats stay in your library, untouched, and show the exact reason when you try to play them.</p>');
  }
  function diagSheet() { openSheet(sheetHead('Diagnostics') + '<pre class="mp-pre">' + esc(MP.diag.length ? JSON.stringify(MP.diag.slice(-12), null, 2) : 'No problems recorded.') + '</pre><div class="mp-btnrow pad"><button type="button" class="mp-btn sm" data-act="copy-diag">Copy report</button></div>'); }
  function songPicker(plId) {
    const p = MP.plById(plId), views = MP.lib().views.slice().sort(sorters.title), have = new Set(p.trackIds); pickSel = new Set();
    openSheet(sheetHead('Add songs', p.name) + '<div class="mp-searchbar sm">' + svg('search', 18) + '<input id="mpPickSearch" type="search" placeholder="Filter songs" autocomplete="off"></div><div class="mp-list pick" id="mpPickList">' + views.filter(v => !have.has(v.id)).map(v => '<div class="mp-row mp-pick-row" data-s="' + esc(C.norm(v.title + ' ' + v.artist)) + '"><button type="button" class="mp-ibtn sm" data-act="pick-play" data-id="' + v.id + '" aria-label="Play ' + esc(v.title) + '">' + svg('play', 18) + '</button>' + coverEl('t', v.id, 'sm', v.title, v.albumKey) + '<span class="mp-row-copy"><strong>' + esc(v.title) + '</strong><small>' + esc(v.artist) + '</small></span><button type="button" class="mp-ibtn sm" data-act="pick-toggle" data-id="' + v.id + '" aria-label="Select song"><span class="mp-check"></span></button></div>').join('') + '</div><div class="mp-btnrow pad"><button type="button" class="mp-btn primary" data-act="pick-save" data-id="' + esc(plId) + '">Add selected</button></div>', 'pick');
  }
  let pickSel = new Set();

  /* ───────────── cover editor (square 1:1 crop) ───────────── */
  let crop = null;
  function coverEditor(target, label) {
    crop = { target, img: null, zoom: 1, px: 0, py: 0 };
    openSheet(sheetHead('Cover artwork', label) + '<div class="mp-pad"><div class="mp-crop" id="mpCrop"><canvas id="mpCropCv" width="320" height="320"></canvas><span class="mp-crop-empty" id="mpCropEmpty">' + svg('image', 36) + '<b>Choose a square image from your Gallery</b></span></div>' +
      '<label class="mp-slider"><span>Zoom</span><input type="range" id="mpCropZoom" min="1" max="4" step="0.05" value="1" disabled></label><p class="mp-dim">Drag the image to reposition. The saved cover is always a 1:1 square — nothing is stretched.</p>' +
      '<div class="mp-btnrow"><button type="button" class="mp-btn" data-act="crop-choose">' + svg('image', 16) + 'Choose image</button>' + (MP.covers[target] ? '<button type="button" class="mp-btn danger" data-act="crop-remove">Remove custom cover</button>' : '') + '<button type="button" class="mp-btn primary" id="mpCropSave" data-act="crop-save" disabled>Save cover</button></div></div>', 'crop');
    const cv = $('mpCropCv'); let drag = null;
    cv.addEventListener('pointerdown', e => { if (!crop.img) return; drag = { x: e.clientX, y: e.clientY, px: crop.px, py: crop.py }; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', e => { if (!drag) return; const k = 2.2 / Math.max(1, crop.zoom); crop.px = Math.max(-1, Math.min(1, drag.px - (e.clientX - drag.x) / cv.clientWidth * k)); crop.py = Math.max(-1, Math.min(1, drag.py - (e.clientY - drag.y) / cv.clientHeight * k)); drawCrop(); });
    cv.addEventListener('pointerup', () => { drag = null; });
    drawCrop();
  }
  function drawCrop(out) {
    const cv = out || $('mpCropCv'); if (!cv || !crop) return; const x = cv.getContext('2d'), s = cv.width; x.fillStyle = '#111'; x.fillRect(0, 0, s, s);
    if (crop.img) { const r = C.cropRect(crop.img.width, crop.img.height, crop.zoom, crop.px, crop.py); x.drawImage(crop.img, r.sx, r.sy, r.side, r.side, 0, 0, s, s); }
  }
  async function cropLoad(file) {
    if (!file || !crop) return; if (!/^image\//.test(file.type)) { MP.toast('Please choose an image file.', 'warning'); return; }
    try { const bmp = await createImageBitmap(file); crop.img = bmp; crop.zoom = 1; crop.px = crop.py = 0; $('mpCropZoom').disabled = false; $('mpCropZoom').value = 1; $('mpCropSave').disabled = false; $('mpCropEmpty').classList.add('hidden'); drawCrop(); }
    catch (_) { MP.toast('That image could not be opened.', 'error'); }
  }
  function cropSave() {
    if (!crop || !crop.img) return; const cv = doc.createElement('canvas'); cv.width = cv.height = 512; drawCrop(cv);
    const url = cv.toDataURL('image/jpeg', 0.86); const key = crop.target;
    if (MP.setUserCover(key, url)) { if (key.startsWith('pl:')) MP.updatePl(key.slice(3), {}); MP.toast('Cover saved'); closeSheet(); renderPage(true); }
  }
  const pickImage = () => { const i = $('mpImgPick'); i.value = ''; i.click(); };

  /* ───────────── actions ───────────── */
  const dsIds = el => (el.dataset.ids || '').split(',').filter(Boolean).map(Number);
    let pendingConfirm = null;
  const ACT = {
    tab(el) { closeSheet(); const p = el.dataset.page; if (p === 'now') { if (page !== 'now') go('now'); } else go(p); },
    back() { back(); }, 'close-app'() { window.SheeshCloseApp?.(); }, 'close-sheet': closeSheet, confirmed() { const f = pendingConfirm; pendingConfirm = null; closeSheet(); f && f(); },
    quick(el) { const to = el.dataset.to; if (to === 'playlists') go('playlists'); else { libTab = to; ls.set('libTab', libTab); go('library'); } },
    'open-library'(el) { libTab = 'tracks'; libFilter = el.dataset.filter || 'all'; go('library'); },
    'lib-tab'(el) { libTab = el.dataset.v; ls.set('libTab', libTab); selecting = false; renderPage(); }, 'lib-filter'(el) { libFilter = el.dataset.f; renderPage(); },
    'search-scope'(el) { searchScope = el.dataset.s; const r = $('mpResults'); root.querySelectorAll('[data-act="search-scope"]').forEach(b => b.classList.toggle('on', b === el)); r.innerHTML = searchResults(); observeArt(r); paintVL(true); },
    'play-track'(el) { const ctx = el.dataset.ctx || 'songs'; const ids = ctxIds(ctx); const id = Number(el.dataset.id); if (!ids.includes(id)) ids.unshift(id); MP.playContext(ids, id, ctxLabel(ctx)); },
    'play-ctx'(el) { const ids = ctxIds(el.dataset.ctx); if (ids.length) MP.playContext(ids, ids[0], ctxLabel(el.dataset.ctx), false); },
    'shuffle-ctx'(el) { const ids = ctxIds(el.dataset.ctx); if (ids.length) MP.playContext(ids, ids[Math.floor(Math.random() * ids.length)], ctxLabel(el.dataset.ctx), true); },
    'resume-session'() { MP.resumeNow(); go('now'); }, 'open-now'() { go('now'); },
    'toggle-play'() { MP.toggle(); }, next() { MP.next(false); }, prev() { MP.previous(); }, shuffle() { MP.setShuffleMode(!settings.shuffle); nowUpdate(); }, repeat() { MP.cycleRepeat(); nowUpdate(); },
    like(el) { MP.toggleFav(el.dataset.id || MP.cur); if (sheetOpen) closeSheet(); }, 'track-menu'(el) { trackMenu(Number(el.dataset.id), el.dataset.ctx); },
    'play-next'(el) { MP.playNextInsert(Number(el.dataset.id)); closeSheet(); MP.toast('Will play next'); }, 'add-queue'(el) { MP.addToQueue(Number(el.dataset.id)); closeSheet(); MP.toast('Added to queue'); },
    'add-current'(el) { playlistPicker([Number(el.dataset.id || MP.cur)]); }, 'add-to-pl'(el) { const ids = dsIds(el); MP.addToPlaylist(el.dataset.id, ids).then(ok => ok && closeSheet()); },
    'new-playlist'() { nameDialog('New playlist', [{ name: 'name', label: 'Name', req: true }, { name: 'desc', label: 'Description (optional)', area: true }], 'new-pl', 'Create'); },
    'new-playlist-with'(el) { pendingIds = dsIds(el); nameDialog('New playlist', [{ name: 'name', label: 'Name', req: true }, { name: 'desc', label: 'Description (optional)', area: true }], 'new-pl', 'Create'); },
    'open-playlist'(el) { push('playlist', el.dataset.id); }, 'open-album'(el) { push('album', el.dataset.key); }, 'open-artist'(el) { push('artist', el.dataset.key); }, 'open-folder'(el) { push('folder', el.dataset.key); },
    'goto-album'(el) { closeSheet(); push('album', el.dataset.key); }, 'goto-artist'(el) { closeSheet(); push('artist', el.dataset.key); }, 'open-stats'() { closeSheet(); push('stats', 'x'); }, 'open-history'() { closeSheet(); push('history', 'x', { f: 'all' }); }, 'open-dups'() { closeSheet(); push('dups', 'x'); },
    'hist-filter'(el) { stack[stack.length - 1].f = el.dataset.f; renderPage(true); }, 'clear-history'() { confirmSheet('Clear listening history?', 'Recently played, play counts and listening statistics are reset. Your library, playlists and favourites are not affected.', 'Clear history', () => { MP.clearHistory('all'); renderPage(true); }); },
    'pin-album'(el) { MP.togglePinAlbum(el.dataset.key); renderPage(true); }, 'fav-artist'(el) { MP.toggleFavArtist(el.dataset.key); renderPage(true); },
    'album-menu'(el) { albumMenu(el.dataset.key); }, 'queue-album'(el) { MP.lib().albums.get(el.dataset.key)?.tracks.forEach(v => MP.addToQueue(v.id)); closeSheet(); MP.toast('Album added to queue'); },
    'edit-album'(el) { const a = MP.lib().albums.get(el.dataset.key); pendingKey = el.dataset.key; nameDialog('Edit album', [{ name: 'album', label: 'Album', value: a.single ? '' : a.name }, { name: 'artist', label: 'Artist', value: a.artist }, { name: 'year', label: 'Year', value: a.year, max: 4 }], 'edit-album'); },
    'edit-track'(el) { const v = MP.V(MP.byId(el.dataset.id)); pendingKey = v.id; nameDialog('Edit track info', [{ name: 'title', label: 'Title', value: v.title, req: true }, { name: 'artist', label: 'Artist', value: v.artist }, { name: 'album', label: 'Album', value: v.album }, { name: 'year', label: 'Year', value: v.year, max: 4 }], 'edit-track'); },
    'track-info'(el) { trackInfo(Number(el.dataset.id)); }, 'share-track'(el) { window.MusicV2Standalone?.shareTrack?.(Number(el.dataset.id)).catch(e => MP.toast(e.message, 'error')); closeSheet(); },
    'cover-track'(el) { coverEditor('tr:' + el.dataset.id, 'This track'); }, 'cover-album'(el) { coverEditor('al:' + el.dataset.key, 'Album'); }, 'cover-album-remove'(el) { MP.setUserCover('al:' + el.dataset.key, null); closeSheet(); renderPage(true); },
    'refresh-track-art'(el) { closeSheet(); MP.refreshArtwork({ track: MP.byId(el.dataset.id) }); }, 'refresh-album-art'(el) { closeSheet(); MP.refreshArtwork({ album: MP.lib().albums.get(el.dataset.key) }); }, 'find-art'() { closeSheet(); MP.refreshArtwork({}); },
    'pl-menu'(el) { plMenu(el.dataset.id); }, 'pl-rename'(el) { const p = MP.plById(el.dataset.id); pendingKey = p.id; nameDialog('Rename playlist', [{ name: 'name', label: 'Name', value: p.name, req: true }, { name: 'desc', label: 'Description', value: p.description, area: true }], 'edit-pl'); },
    'pl-cover'(el) { coverEditor('pl:' + el.dataset.id, 'Playlist'); }, 'pl-cover-remove'(el) { MP.setUserCover('pl:' + el.dataset.id, null); MP.updatePl(el.dataset.id, {}); closeSheet(); renderPage(true); },
    'pl-pin'(el) { MP.togglePinPl(el.dataset.id); closeSheet(); }, 'pl-dup'(el) { MP.duplicatePl(el.dataset.id).then(ok => ok && MP.toast('Playlist duplicated')); closeSheet(); },
    'pl-delete'(el) { const p = MP.plById(el.dataset.id); confirmSheet('Delete “' + p.name + '”?', 'The playlist and its custom cover are removed. Songs stay in your library.', 'Delete', async () => { if (await MP.deletePlaylist(p.id)) { stack = []; renderPage(); } }); },
    'pl-add-songs'(el) { songPicker(el.dataset.id); }, 'pick-play'(el) { const id = Number(el.dataset.id); if (MP.cur === id) MP.toggle(); else MP.playContext(MP.lib().views.map(v => v.id), id, 'Playlist preview'); }, 'pick-toggle'(el) { const id = Number(el.dataset.id); pickSel.has(id) ? pickSel.delete(id) : pickSel.add(id); el.classList.toggle('sel', pickSel.has(id)); el.querySelector('.mp-check').innerHTML = pickSel.has(id) ? svg('check', 16) : ''; el.setAttribute('aria-pressed', String(pickSel.has(id))); },
    'pick-save'(el) { MP.addToPlaylist(el.dataset.id, [...pickSel]).then(ok => ok && closeSheet()); },
    'pl-reorder'() { const top = stack[stack.length - 1]; top.edit = !top.edit; renderPage(true); }, 'pl-up'(el) { MP.reorderPlaylist(el.dataset.id, Number(el.dataset.i), Number(el.dataset.i) - 1); }, 'pl-down'(el) { MP.reorderPlaylist(el.dataset.id, Number(el.dataset.i), Number(el.dataset.i) + 1); }, 'pl-remove'(el) { MP.removeFromPlaylist(el.dataset.id, el.dataset.tid); },
    'toggle-select'(el) { if (!selecting) { selecting = true; renderPage(true); return; } if (el.dataset.id) { const id = Number(el.dataset.id); selection.has(id) ? selection.delete(id) : selection.add(id); } else { selecting = false; selection.clear(); } renderPage(true); },
    'start-select'() { closeSheet(); libTab = 'tracks'; selecting = true; go('library'); }, 'sel-queue'() { [...selection].reverse().forEach(id => MP.playNextInsert(id)); MP.toast('Queued ' + selection.size); selection.clear(); selecting = false; renderPage(true); },
    'sel-add'() { if (selection.size) playlistPicker([...selection]); }, 'sel-new'() { if (!selection.size) return; pendingIds = [...selection]; nameDialog('New playlist from selection', [{ name: 'name', label: 'Name', req: true }], 'new-pl', 'Create'); },
    queue() { queueSheet(); }, 'q-play'(el) { MP.playQueueIndex(Number(el.dataset.i)); }, 'q-up'(el) { MP.queueMoveItem(Number(el.dataset.i), Number(el.dataset.i) - 1); }, 'q-down'(el) { MP.queueMoveItem(Number(el.dataset.i), Number(el.dataset.i) + 1); }, 'q-remove'(el) { MP.queueRemoveItem(Number(el.dataset.i)); },
    'q-clear'() { MP.queueClear(); }, 'q-save'() { nameDialog('Save queue as playlist', [{ name: 'name', label: 'Name', value: 'Queue ' + new Date().toLocaleDateString(), req: true }], 'q-save', 'Save'); },
    'q-history'() { const h = MP.qHistory; openSheet(sheetHead('Queue history', 'Previous queues you replaced') + '<div class="mp-opts">' + (h.length ? h.map((x, i) => '<button type="button" class="mp-opt" data-act="q-restore" data-i="' + i + '">' + svg('clock', 20) + '<span>' + esc(x.label) + '<small>' + plural(x.ids.length, 'song') + ' · ' + new Date(x.t).toLocaleString() + '</small></span></button>').join('') : '<p class="mp-pad mp-dim">No earlier queues yet.</p>') + '</div>'); },
    'q-restore'(el) { closeSheet(); MP.restoreQueueFromHistory(Number(el.dataset.i)); },
    'speed-sheet'() { speedSheet(); }, 'set-speed'(el) { MP.setSpeed(Number(el.dataset.v)); closeSheet(); nowUpdate(); }, 'sleep-sheet'() { sleepSheet(); }, 'set-sleep'(el) { MP.setSleep(Number(el.dataset.m)); closeSheet(); sleepBadge(); },
    'now-volume'() { volumeSheet(); }, 'eq-sheet'() { eqSheet(); }, 'eq-reset'() { [0, 1, 2, 3, 4].forEach(i => MP.setEq(i, 0)); eqSheet(); }, 'format-sheet'() { formatSheet(); }, 'diag-sheet'() { diagSheet(); }, 'copy-diag'() { navigator.clipboard?.writeText(JSON.stringify(MP.diag, null, 2)); MP.toast('Copied'); },
    'open-settings'() { settingsSheet(); }, 'set-theme'(el) { MP.setSetting('theme', el.dataset.v); applyTheme(); settingsSheet(); }, 'set-accent'(el) { MP.setSetting('accent', el.dataset.v); applyTheme(); settingsSheet(); },
    viz(el) { const m = el.dataset.mode; MP.setSetting('viz', m); if (m === 'wave' && settings.reactive) MP.ensureGraph(); MP.ctxResume(); if (sheetOpen) settingsSheet(); if (page === 'now') { root.querySelectorAll('.mp-vizpick button').forEach(b => { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-selected', String(b.dataset.mode === m)); }); const t = MP.byId(MP.cur); if (t) { const v = MP.V(t); MP.getArt(v).then(a => { mountViz(v, a.url); nowUpdate(); }); } } },
    'import-menu'() { openSheet(sheetHead('Import music') + '<div class="mp-opts">' + opt('import-files', 'plus', 'Import audio files') + opt('import-folder', 'folder', 'Import a folder') + '</div>'); },
    'import-files'() { closeSheet(); if (window.SheeshPlatform?.importMusicFiles && !window.MusicV2Standalone) MP.importPlatform('files'); else $('mpFilePick').click(); },
    'import-folder'() { closeSheet(); if (window.SheeshPlatform?.importMusicFolder && !window.MusicV2Standalone) MP.importPlatform('folder'); else $('mpFolderPick').click(); },
    'request-audio'() { window.MusicV2Standalone?.requestAudioAccess?.().then(() => MP.loadLibrary()).catch(e => MP.toast(e.message, 'error')); }, reload() { MP.loadLibrary(); },
    'crop-choose'() { pickImage(); }, 'crop-save'() { cropSave(); }, 'crop-remove'() { MP.setUserCover(crop.target, null); if (crop.target.startsWith('pl:')) MP.updatePl(crop.target.slice(3), {}); closeSheet(); renderPage(true); },
    'goto-artist-now'() { }
  };
  let pendingIds = null, pendingKey = null;
  Object.assign(ACT, {
    tab(el) { closeSheet(); closeDialog(); if (selecting) { selecting = false; selection.clear(); } const p = el.dataset.page; if (p === 'now') { if (page !== 'now') go('now'); else renderPage(true); } else go(p); },
    'dlg-cancel': closeDialog, 'dlg-ok'() { const f = dlgConfirm; closeDialog(); f && f(); },
    'start-select'(el) { closeSheet(); startSelect(el && el.dataset.id); },
    'toggle-select'(el) { if (!selecting) { startSelect(); return; } if (el.dataset.id) { const id = Number(el.dataset.id); selection.has(id) ? selection.delete(id) : selection.add(id); paintSelRow(el); } },
    'sel-done'() { exitSelect(); }, 'sel-all'() { scopeIds().forEach(id => selection.add(id)); renderPage(true); }, 'sel-none'() { selection.clear(); renderPage(true); },
    'sel-play'() { const ids = selIds(); if (ids.length) { MP.playContext(ids, ids[0], 'Selection', false); exitSelect(); } },
    'sel-enqueue'() { const ids = selIds(); ids.forEach(id => MP.addToQueue(id)); MP.toast(plural(ids.length, 'song') + ' added to queue'); exitSelect(); },
    'sel-add'() { const ids = selIds(); if (ids.length) playlistPicker(ids); },
    'sel-fav'() { const ids = selIds(), all = ids.every(id => MP.favs.has(id)); ids.forEach(id => { if (MP.favs.has(id) === all) MP.toggleFav(id); }); MP.toast(all ? 'Removed from favorites' : plural(ids.length, 'song') + ' added to favorites'); exitSelect(); },
    'sel-remove'() { confirmRemove(selIds()); }, 'sel-delete'() { confirmDelete(selIds()); },
    'lib-remove'(el) { closeSheet(); confirmRemove([Number(el.dataset.id)]); }, 'lib-delete'(el) { closeSheet(); confirmDelete([Number(el.dataset.id)]); },
    'bulk-remove'(el) { closeSheet(); confirmRemove(dsIds(el), el.dataset.label); }, 'bulk-delete'(el) { closeSheet(); confirmDelete(dsIds(el), el.dataset.label); },
    'bulk-next'(el) { const ids = dsIds(el); [...ids].reverse().forEach(id => MP.playNextInsert(id)); closeSheet(); MP.toast(plural(ids.length, 'song') + ' will play next'); },
    'bulk-queue'(el) { const ids = dsIds(el); ids.forEach(id => MP.addToQueue(id)); closeSheet(); MP.toast(plural(ids.length, 'song') + ' added to queue'); },
    'bulk-playlist'(el) { playlistPicker(dsIds(el)); }, 'bulk-play'(el) { const ids = dsIds(el); closeSheet(); if (ids.length) MP.playContext(ids, ids[0], 'Folder', false); },
    'pl-remove-track'(el) { MP.removeFromPlaylist(el.dataset.id, el.dataset.tid); closeSheet(); MP.toast('Removed from playlist'); },
    'artist-menu'(el) { artistMenu(el.dataset.key); }, 'folder-menu'(el) { folderMenu(el.dataset.key); }, 'lib-menu'() { libMenu(); },
    'sort-sheet'(el) { sortSheet(el.dataset.kind); },
    'set-sort'(el) { if (el.dataset.kind === 'pl') { plSort = el.dataset.v; ls.set('plSort', plSort); } else { trackSort = el.dataset.v; MP.setSetting('sort', trackSort); } closeSheet(); renderPage(true); },
    'pl-desc'(el) { const p = MP.plById(el.dataset.id); pendingKey = p.id; nameDialog('Edit description', [{ name: 'desc', label: 'Description', value: p.description, area: true }], 'edit-pl-desc'); },
    'pl-rename'(el) { const p = MP.plById(el.dataset.id); pendingKey = p.id; nameDialog('Rename playlist', [{ name: 'name', label: 'Name', value: p.name, req: true }], 'edit-pl'); },
    'open-folder'(el) { closeSheet(); push('folder', el.dataset.key); },
    'add-to-pl'(el) { const ids = dsIds(el); MP.addToPlaylist(el.dataset.id, ids).then(ok => { if (ok) { closeSheet(); if (ids.length > 1) exitSelect(); } }); },
    'open-settings'() { closeSheet(); push('settings', 'x'); },
    'set-theme'(el) { MP.setSetting('theme', el.dataset.v); applyTheme(); renderPage(true); }, 'set-accent'(el) { MP.setSetting('accent', el.dataset.v); applyTheme(); renderPage(true); },
    'restore-removed'() { MP.restoreRemoved().then(n => { MP.toast(n ? plural(n, 'track') + ' restored to your library' : 'Nothing to restore'); renderPage(true); }); },
    'speed-open'() { speedSheet(); }, 'sleep-open'() { sleepSheet(); },
    viz(el) { const m = el.dataset.mode; MP.setSetting('viz', m); if (m === 'wave' && settings.reactive) MP.ensureGraph(); MP.ctxResume(); if (stack.length && stack[stack.length - 1].type === 'settings') renderPage(true); if (page === 'now') { const pk = root.querySelector('.mp-vizpick'); if (pk) pk.style.setProperty('--vi', Math.max(0, Viz.MODES.findIndex(x => x.id === m))); root.querySelectorAll('.mp-vizpick button').forEach(b => { b.classList.toggle('on', b.dataset.mode === m); b.setAttribute('aria-selected', String(b.dataset.mode === m)); }); const t = MP.byId(MP.cur); if (t) { const v = MP.V(t); MP.getArt(v).then(a => { mountViz(v, a.url); nowUpdate(); }); } } }
  });
  /* A sheet action may ask to dismiss the sheet first (data-close) so that follow-up screens are never covered by it. */
  const baseDispatch = ACT;
  ACT['goto-artist'] = el => { closeSheet(); if (page === 'now') { lastPage = 'library'; page = 'library'; $('mpNow').classList.remove('open'); } push('artist', el.dataset.key); };
  root.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (!el || !root.contains(el)) return; const f = ACT[el.dataset.act]; if (f) { e.preventDefault(); if (el.dataset.close && sheetOpen) closeSheet(); f(el, e); } });
  root.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"][data-act]')) { e.preventDefault(); e.target.click(); } });
  root.addEventListener('submit', async e => {
    const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault(); const d = Object.fromEntries(new FormData(f)), kind = f.dataset.form;
    if (kind === 'new-pl') { const p = await MP.createPlaylist(d.name, pendingIds || [], d.desc); pendingIds = null; if (p) { closeSheet(); selecting = false; selection.clear(); MP.toast('Created “' + p.name + '”'); if (page !== 'playlists') go('playlists'); else renderPage(true); } }
    else if (kind === 'edit-pl') { if (await MP.renamePlaylist(pendingKey, d.name)) closeSheet(); }
    else if (kind === 'edit-pl-desc') { if (await MP.updatePl(pendingKey, { description: String(d.desc || '').trim().slice(0, 300) })) { closeSheet(); MP.toast('Description saved'); } }
    else if (kind === 'edit-track') { MP.editTrack(pendingKey, { title: d.title.trim(), artist: d.artist.trim(), album: d.album.trim(), year: d.year.trim() }); closeSheet(); MP.toast('Saved. The audio file itself is unchanged.'); }
    else if (kind === 'edit-album') { MP.editAlbum(pendingKey, { album: d.album.trim(), artist: d.artist.trim(), year: d.year.trim() }); closeSheet(); stack = []; renderPage(true); }
    else if (kind === 'q-save') { const p = await MP.queueToPlaylist(d.name); if (p) { closeSheet(); MP.toast('Saved “' + p.name + '”'); } }
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'mpSearch') { search = t.value; clearTimeout(t._d); t._d = setTimeout(() => { const r = $('mpResults'); r.innerHTML = searchResults(); observeArt(r); paintVL(true); }, 120); }
    else if (t.id === 'mpPickSearch') { const q = C.norm(t.value); root.querySelectorAll('#mpPickList .mp-row').forEach(r => { r.style.display = !q || r.dataset.s.includes(q) ? '' : 'none'; }); }
    else if (t.id === 'mpSeek') { seeking = true; t.closest('.mp-seek')?.classList.add('drag'); nowTime(); }
    else if (t.id === 'mpVol') MP.setVolume(Number(t.value) / 100);
    else if (t.id === 'mpCropZoom' && crop) { crop.zoom = Number(t.value); drawCrop(); }
    else if (t.dataset.eq !== undefined) MP.setEq(Number(t.dataset.eq), Number(t.value));
    else if (t.id === 'mpXf') { MP.setSetting('crossfade', Number(t.value)); $('mpXfv').textContent = Number(t.value) ? t.value + ' s' : 'Off'; }
    else if (t.id === 'mpAccent') { MP.setSetting('accent', t.value); applyTheme(); }
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'mpSeek') { const d = MP.duration(); MP.seek(Number(t.value) / 1000 * d); seeking = false; t.closest('.mp-seek')?.classList.remove('drag'); }
    else if (t.dataset.set) { MP.setSetting(t.dataset.set, t.checked); applyTheme(); if (t.dataset.set === 'onlineArt' && t.checked) MP.queueNetArt(); if (t.dataset.set === 'autoRefresh' && t.checked) MP.enrich(); MP.updateSession(); }
    else if (t.id === 'mpEqOn') MP.setEqOn(t.checked);
    else if (t.dataset.change === 'sort') { trackSort = t.value; MP.setSetting('sort', trackSort); renderPage(true); }
    else if (t.dataset.change === 'plsort') { plSort = t.value; ls.set('plSort', plSort); renderPage(true); }
    else if (t.id === 'mpFilePick' || t.id === 'mpFolderPick') { MP.importFiles(t.files); t.value = ''; }
    else if (t.id === 'mpImgPick') cropLoad(t.files && t.files[0]);
  });
  // Drag & drop import (desktop / webview)
  root.addEventListener('dragover', e => e.preventDefault()); root.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files?.length) MP.importFiles(e.dataTransfer.files); });
  window.addEventListener('sheesh-music-import', async e => { const tr = e?.detail?.tracks; if (!Array.isArray(tr) || !tr.length) return; window.ShytphoneOpenApp?.('musicPro'); const imp = window.SheeshPlatform?.importSharedMusic; if (!imp) { MP.toast('This build cannot store shared audio yet.', 'warning'); return; } try { const res = await imp({ tracks: tr }); await MP.loadLibrary({ quiet: true }); MP.toast(res?.imported ? 'Added ' + res.imported + ' shared track(s)' : 'Nothing new to add'); } catch (err) { MP.toast(err?.message || 'Could not add the shared audio.', 'error'); } });

  
  /* Long-press a row to start selecting. */
  (() => {
    let lp = null, fired = false;
    root.addEventListener('pointerdown', e => { const r = e.target.closest('.mp-row[data-act="play-track"]'); if (!r || selecting || e.target.closest('button')) return; fired = false; lp = { x: e.clientX, y: e.clientY, id: r.dataset.id, timer: setTimeout(() => { fired = true; if (navigator.vibrate) try { navigator.vibrate(12); } catch (_) {} startSelect(r.dataset.id); }, 480) }; });
    root.addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 9) { clearTimeout(lp.timer); lp = null; } });
    const stop = () => { if (lp) { clearTimeout(lp.timer); lp = null; } };
    root.addEventListener('pointerup', stop); root.addEventListener('pointercancel', stop); scroller.addEventListener('scroll', stop, { passive: true });
    root.addEventListener('click', e => { if (fired) { fired = false; e.stopPropagation(); e.preventDefault(); } }, true);
  })();
  /* Drag a sheet down (by its handle or header) to dismiss it. */
  (() => {
    let sd = null;
    root.addEventListener('pointerdown', e => { const g = e.target.closest('.mp-sheet-grab,.mp-sheet-fixed'); if (!g || !sheetOpen || e.target.closest('button,input')) return; sd = { y: e.clientY, t: performance.now(), dy: 0 }; $('mpSheet').classList.add('drag'); try { g.setPointerCapture(e.pointerId); } catch (_) {} });
    root.addEventListener('pointermove', e => { if (!sd) return; sd.dy = Math.max(0, e.clientY - sd.y); $('mpSheet').style.transform = 'translateY(' + sd.dy + 'px)'; });
    const end = () => { if (!sd) return; const sh = $('mpSheet'), v = sd.dy / Math.max(1, performance.now() - sd.t), close = sd.dy > 110 || (v > .6 && sd.dy > 30); sd = null; sh.classList.remove('drag'); sh.style.transform = ''; if (close) closeSheet(); };
    root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
    root.addEventListener('keydown', e => { if (e.key === 'Escape') { if (dialogOpen) closeDialog(); else if (sheetOpen) closeSheet(); } });
  })();

  /* ───────────── engine events ───────────── */
  let toastTimer = 0;
  MP.on('toast', ({ msg, kind }) => { const t = $('mpToast'); t.textContent = msg; t.dataset.kind = kind; t.classList.add('show'); clearTimeout(toastTimer); if (kind !== 'loading') toastTimer = setTimeout(() => t.classList.remove('show'), kind === 'error' ? 6000 : 3200); });
  MP.on('library', scheduleRender); MP.on('playlists', () => { scheduleRender(); if (sheetOpen === true) { /* keep sheet */ } });
  MP.on('favs', () => { scheduleRender(); if (page === 'now') { const b = $('mpLike'); const t = MP.byId(MP.cur); if (b && t) { b.innerHTML = svg(MP.favs.has(t.id) ? 'heartFill' : 'heart', 28); b.classList.toggle('on', MP.favs.has(t.id)); } } });
  MP.on('history', scheduleRender); MP.on('lib-state', scheduleRender); MP.on('settings', k => { if (k === 'reduce' || k === 'theme' || k === 'accent') applyTheme(); });
  MP.on('track', () => { renderMini(); if (page === 'now') nowRender(); markRows(); refreshQueueSheet(); });
  MP.on('state', () => { renderMini(); if (page === 'now') nowUpdate(); markRows(); });
  MP.on('time', nowTime); MP.on('queue', refreshQueueSheet); MP.on('sleep', sleepBadge);
  function markRows() { root.querySelectorAll('.mp-row[data-id]').forEach(r => { const c = Number(r.dataset.id) === MP.cur; r.classList.toggle('cur', c); }); }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && vizCtl) vizCtl.update(); if (!document.hidden && MP.tracks.length && settings.autoRefresh && !root.classList.contains('hidden')) MP.loadLibrary({ quiet: true }); });
  new MutationObserver(() => { /* the launcher toggles .hidden: re-sync the animated stage when the app becomes visible again */ if (!root.classList.contains('hidden') && vizCtl) vizCtl.update(); }).observe(root, { attributes: true, attributeFilter: ['class'] });

  /* ───────────── public API (app.js, notification shade) ───────────── */
  const api = {
    open() { applyTheme(); if (!MP.libLoaded && !MP.loadingLib) MP.loadLibrary(); MP.loadPlaylists(); renderPage(true); renderMini(); },
    close() { closeSheet(); closeDialog(); /* playback intentionally continues in the background */ },
    back() { if (dialogOpen) { closeDialog(); return true; } if (sheetOpen) { closeSheet(); return true; } return back(); },
    getMediaState() { const t = MP.byId(MP.cur), v = t && MP.V(t); return { title: v?.title || '', artist: v?.artist || 'Music Pro', playing: MP.playing(), currentTime: Number(MP.curEl().currentTime) || 0, duration: MP.duration() }; },
    togglePlayback: () => MP.toggle(), next: () => MP.next(false), previous: () => MP.previous(), seek: s => MP.seek(Number(s)),
    toggleShuffle: () => MP.setShuffleMode(!settings.shuffle), cycleRepeat: () => MP.cycleRepeat(), getOptions: () => ({ shuffle: settings.shuffle, repeat: settings.repeat, speed: settings.speed, sleep: MP.sleep.mode, visualizer: settings.viz }),
    sessionOwner: MP.sessionOwner
  };
  window.ShytphoneMusicPro = api;
  window.ShytphoneMusic = api; // compatibility alias for notification-shade.js / older callers; no second player exists
  renderPage(); renderMini();
  if (!MP.tracks.length && !root.classList.contains('hidden')) api.open();
})();
