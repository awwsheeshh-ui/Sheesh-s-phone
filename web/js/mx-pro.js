/* MX Pro — library, home (Local / Video / Search), folders, sheets, local tools and the Settings tree.
   The player lives in mx-pro-player.js. Pure logic is in mx-pro-core.js. Public API: window.ShytphoneMxPro. */
(() => {
  'use strict';
  const M = window.MxProCore;
  const view = document.getElementById('mxProView');
  if (!M || !view || window.ShytphoneMxPro) return;
  const doc0 = document;
  const tg = window.Telegram?.WebApp;

  /* ───────── storage ───────── */
  const uid0 = Number(tg?.initDataUnsafe?.user?.id) || 0;
  const SCOPE = uid0 > 0 ? 'shytphone:user:' + uid0 + ':' : 'shytphone:guest:';
  const KEY = SCOPE + 'shytphone-mxpro.state';
  const DB = 'shytphone-mxpro-' + (uid0 > 0 ? uid0 : 'guest');
  const readJSON = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; } };
  let S = M.normalizeState(readJSON(KEY));
  let saveT = 0;
  function save(now) { clearTimeout(saveT); const go = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (_) { toast('Storage is full'); } }; now ? go() : (saveT = setTimeout(go, 250)); }
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore('media', { keyPath: 'id' }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('media', mode); const st = t.objectStore('media'); const out = fn(st); t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); }); };
  const dbAll = () => db().then(d => new Promise((res, rej) => { const r = d.transaction('media').objectStore('media').getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); }));
  const dbPut = rec => tx('readwrite', s => s.put(rec));
  const dbDel = id => tx('readwrite', s => s.delete(id));
  let LIB = [];
  const byId = id => LIB.find(i => i.id === id);
  const urlCache = new Map();
  const blobUrl = it => { let u = urlCache.get(it.id); if (!u) { u = URL.createObjectURL(it.blob); urlCache.set(it.id, u); } return u; };
  const privateIds = () => new Set(S.privacy.ids);
  const visible = () => LIB.filter(i => !i.deleted && !privateIds().has(i.id) && !(S.settings.hiddenFolders || []).includes(i.folder));

  /* ───────── helpers / icons ───────── */
  const $ = (s, r) => (r || view).querySelector(s), $$ = (s, r) => Array.from((r || view).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hap = () => { try { navigator.vibrate?.(6); } catch (_) {} };
  const I = {
    back: '<path d="M19 12H5M12 19l-7-7 7-7"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>', layout: '<rect x="3.5" y="4" width="17" height="16" rx="1.5"/><path d="M12 4v16M3.5 11h8.5M12 12.5h8.5"/>', more: '<circle cx="12" cy="5" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="19" r="1.5" fill="currentColor"/>',
    all: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><path d="m13.5 17 2.2 2.2L20 14.8"/>', fm: '<path d="M4 6.5a1.5 1.5 0 0 1 1.5-1.5h4l2 2h7A1.5 1.5 0 0 1 20 8.5v9A1.5 1.5 0 0 1 18.5 19h-13A1.5 1.5 0 0 1 4 17.5z"/>', playlist: '<path d="M4 7h11M4 11.5h11M4 16h6M16 14v6M13 17h6"/>', music: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>', transfer: '<rect x="8" y="3" width="8" height="18" rx="2"/>',
    cleaner: '<path d="M14 4l6 6-6.5 3.5-3-3zM10.5 10.5 4 17l3 3 6.5-6.5M7.5 14.5l2 2"/>', lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>', bin: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/><path d="m10 12 2 2.5 2-2.5" />', shirt: '<path d="m8 4-5 3.5L5 11l2-1v10h10V10l2 1 2-3.5L16 4c-.5 1.5-2 2.3-4 2.3S8.5 5.5 8 4z"/>',
    folderTab: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.4l2 2H19.5A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" class="mx-fill"/>', videoTab: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5v7l6-3.5z" class="mx-fill"/>', searchTab: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.4-4.4"/>',
    chev: '<path d="m9 6 6 6-6 6"/>', down: '<path d="m6 9 6 6 6-6"/>', play: '<path d="M8 5.5v13l11-6.5z" class="mx-fill"/>', check: '<path d="m5 12.5 4.5 4.5L19 7"/>', close: '<path d="M18 6 6 18M6 6l12 12"/>',
    title: '<path d="M4 9h6M4 5h6M4 5v0M11.5 14 7 4M3.5 14l4-10M5 12h5M15 6v12M12.5 15.5 15 18l2.5-2.5"/>', date: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3.5V6.5M15 3.5V6.5M8 14h8"/>', played: '<path d="M12 7v5l3 2"/><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/>', status: '<circle cx="12" cy="12" r="8.5"/><path d="M10.5 8.8v6.4l5-3.2z" class="mx-fill"/>', length: '<rect x="3.5" y="5" width="17" height="12" rx="2"/><path d="M10.5 8.5v5l4-2.5zM8 20h8"/>',
    size: '<path d="M6 3.5h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5zM8 15h8M8 18h8"/>', resolution: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M8 9.5v5M8 12h3M11 9.5v5M13.5 9.5v5h1.8a2.5 2.5 0 0 0 0-5z"/>', path: '<path d="M6 3.5h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5z"/><circle cx="12" cy="14" r="2"/><path d="M12 10.5c-2 0-3.5 1.6-3.5 3.3 0 2 3.5 5 3.5 5s3.5-3 3.5-5c0-1.700-1.500-3.300-3.500-3.300z" opacity="0"/>', fps: '<path d="M5 8.5h4M5 8.5v6M9 11.5H5M12 8.5h4a1 1 0 0 1 1 1v4a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1zM5 19h14M5 17.5v3M9 17.5v3M13 17.5v3M17 17.5v3"/>', type: '<path d="M6 3.5h9l3.5 3.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19V5A1.5 1.5 0 0 1 6 3.5z"/><path d="M10 10.5v5l4-2.500z" class="mx-fill"/>',
    allf: '<path d="M3 7a1.500 1.500 0 0 1 1.500-1.500h4l2 2h7A1.500 1.500 0 0 1 19 9v8.500A1.500 1.500 0 0 1 17.500 19h-13A1.500 1.500 0 0 1 3 17.500z"/><text x="13" y="17" font-size="6" fill="currentColor" stroke="none" font-weight="700">ALL</text>', files: '<path d="M6 3.5h9l3.500 3.500V19a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 19V5A1.500 1.500 0 0 1 6 3.500zM8.500 13h7M8.500 16.500h5"/>', foldersI: '<path d="M3.500 6.500A1.500 1.500 0 0 1 5 5h4.500l2 2H19a1.500 1.500 0 0 1 1.500 1.500v9A1.500 1.500 0 0 1 19 19H5a1.500 1.500 0 0 1-1.500-1.500z"/>', listL: '<rect x="4" y="5" width="16" height="5" rx="1"/><rect x="4" y="14" width="16" height="5" rx="1"/>', gridL: '<rect x="4" y="4" width="7" height="7" rx="1.200"/><rect x="13" y="4" width="7" height="7" rx="1.200"/><rect x="4" y="13" width="7" height="7" rx="1.200"/><rect x="13" y="13" width="7" height="7" rx="1.200"/>',
    asc: '<path d="M12 19V6M6.500 11.500 12 6l5.500 5.500"/>', desc: '<path d="M12 5v13M6.500 12.500 12 18l5.500-5.500"/>',
    sList: '<path d="M4 7h16M4 12h16M4 17h16"/>', sPlayer: '<path d="M12 3 4 7.500v9L12 21l8-4.500v-9z"/><circle cx="12" cy="12" r="2.500"/>', sDecoder: '<rect x="6" y="6" width="12" height="12" rx="1.500"/><rect x="9.500" y="9.500" width="5" height="5"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>', sAudio: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M10.500 16V8.500l4-1V14"/><circle cx="9" cy="16" r="1.500"/><circle cx="13" cy="14" r="1.500"/>', sSub: '<rect x="3.500" y="5.500" width="17" height="13" rx="2"/><path d="M6.500 14h5M13.500 14h4M6.500 10.500h2.500M11 10.500h6.500"/>', sGeneral: '<circle cx="12" cy="12" r="8.500"/><path d="M12 7.500v5.500M12 16v.500"/>', sDev: '<rect x="7" y="3.500" width="10" height="17" rx="2.500"/><path d="M10 9 8.500 12l1.500 3M14 9l1.500 3-1.500 3"/>', sLang: '<rect x="6" y="3" width="12" height="18" rx="2"/><path d="m9 17 2-5 2 5M9.700 15.500h2.600"/>',
    heart: '<path d="M12 20s-7.500-4.500-7.500-10A4.200 4.200 0 0 1 12 7.500 4.200 4.200 0 0 1 19.500 10c0 5.500-7.500 10-7.500 10z"/>', folderPlain: '<path d="M2 6.500A2.500 2.500 0 0 1 4.500 4h5.300a2 2 0 0 1 1.600.8l1.100 1.400h7A2.500 2.500 0 0 1 22 8.700v8.800A2.500 2.500 0 0 1 19.500 20h-15A2.500 2.500 0 0 1 2 17.500z"/>',
    camera: '<rect x="4" y="8" width="16" height="11" rx="2"/><path d="M8.500 8 10 5.500h4L15.500 8"/><circle cx="12" cy="13.500" r="3"/>', movies: '<rect x="4" y="8" width="16" height="11" rx="1.500"/><path d="M4 12h16M7.500 8 9 12M12 8l1.500 4M16.500 8 18 12"/>', whatsapp: '<circle cx="12" cy="12" r="7.500"/><path d="M8.500 17.500 7.500 20l2.800-1M9.500 9.500c0 3 2 5 5 5l1-1.500-1.800-.8-.8.8c-1-.4-1.800-1.200-2.200-2.200l.8-.8-.8-1.800z"/>',
    vol: '<path d="M4 10v4h3.500L12 18V6L7.500 10zM15.500 9a4 4 0 0 1 0 6"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2.500M12 18.500V21M3 12h2.500M18.500 12H21M5.600 5.600l1.800 1.800M16.600 16.600l1.800 1.800M5.600 18.400l1.800-1.800M16.600 7.400l1.800-1.800"/>'
  };
  const ic = (n, cls) => '<svg viewBox="0 0 24 24"' + (cls ? ' class="' + cls + '"' : '') + ' aria-hidden="true">' + (I[n] || '') + '</svg>';
  const folderSvg = '<svg viewBox="0 0 84 66"><path d="M4 12a6 6 0 0 1 6-6h20a6 6 0 0 1 4.500 2L40 14h34a6 6 0 0 1 6 6v36a6 6 0 0 1-6 6H10a6 6 0 0 1-6-6z"/></svg>';

  /* ───────── skeleton ───────── */
  view.innerHTML =
    '<section class="mx-screen" id="mxHome"></section><section class="mx-screen mx-off" id="mxBrowse"></section><section class="mx-screen mx-off" id="mxSettings"></section><section class="mx-screen mx-off" id="mxPage"></section><section class="mx-screen mx-off mx-player" id="mxPlayer"></section>' +
    '<div class="mx-scrim" id="mxScrim"></div><div class="mx-card" id="mxCard"></div><div class="mx-sheet" id="mxSheet"></div><div class="mx-toast" id="mxToast" role="status"></div>';
  const SCREENS = { home: $('#mxHome'), browse: $('#mxBrowse'), settings: $('#mxSettings'), page: $('#mxPage'), player: $('#mxPlayer') };
  const st = { screen: 'home', tab: 'local', stack: [], browse: null, q: '', selecting: false, picked: new Set(), card: null, sheet: null, pop: null, disc: false };
  const scrim = $('#mxScrim');
  function go(name, under) { st.screen = name; Object.keys(SCREENS).forEach(k => { SCREENS[k].classList.toggle('mx-off', k !== name && k !== under); SCREENS[k].classList.toggle('mx-under', k === under && k !== name); }); }
  view.addEventListener('scroll', () => { if (view.scrollLeft || view.scrollTop) { view.scrollLeft = 0; view.scrollTop = 0; } });

  /* toast / card / sheet / popover / dialogs */
  let toastT = 0;
  function toast(msg, o) { const el = $('#mxToast'); el.innerHTML = (o && o.icon ? '<i><svg viewBox="0 0 24 24"><path d="M8 5.500v13l11-6.500z"/></svg></i>' : '') + '<span>' + esc(msg) + '</span>'; el.classList.add('mx-show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('mx-show'), (o && o.ms) || 2400); }
  function openCard(html, o) {
    o = o || {}; const c = $('#mxCard'); c.innerHTML = html + (o.noFoot ? '' : '<div class="mx-cfoot">' + (o.cancel === false ? '' : '<button data-cx="cancel">' + (o.cancelLabel || 'Cancel') + '</button>') + '<button class="mx-ok" data-cx="ok">' + (o.okLabel || 'Done') + '</button></div>');
    c.className = 'mx-card mx-show' + (o.cls ? ' ' + o.cls : ''); scrim.style.zIndex = 40; scrim.classList.add('mx-show'); st.card = o;
    c.onclick = e => { const b = e.target.closest('[data-cx]'); if (b) { const k = b.dataset.cx; if (k === 'ok') { if (o.ok && o.ok() === false) return; } else o.cancelFn?.(); closeCard(); return; } o.onclick?.(e); };
  }
  function closeCard() { $('#mxCard').classList.remove('mx-show'); st.card = null; if (!st.sheet) scrim.classList.remove('mx-show'); }
  function openSheet(html, o) { const s = $('#mxSheet'); s.innerHTML = html; s.classList.add('mx-show'); scrim.style.zIndex = 40; scrim.classList.add('mx-show'); st.sheet = o || {}; s.onclick = e => o && o.onclick && o.onclick(e); }
  function closeSheet() { $('#mxSheet').classList.remove('mx-show'); st.sheet = null; if (!st.card) scrim.classList.remove('mx-show'); }
  scrim.addEventListener('click', () => { if (st.card && st.card.modal) return; if (st.card) { st.card.cancelFn?.(); closeCard(); } else if (st.sheet) closeSheet(); });
  function closePop() { st.pop?.el.remove(); st.pop?.off(); st.pop = null; }
  function popover(anchor, items, o) {
    closePop(); o = o || {}; const el = doc0.createElement('div'); el.className = 'mx-pop'; el.innerHTML = items.map((x, i) => '<button data-i="' + i + '" class="' + (x.cls || '') + '">' + esc(x.label) + '</button>').join(''); view.appendChild(el);
    const vr = view.getBoundingClientRect(), ar = anchor.getBoundingClientRect(); const w = el.offsetWidth, h = el.offsetHeight;
    let x = Math.min(vr.width - w - 8, Math.max(8, ar.right - vr.left - w)), y = ar.bottom - vr.top + 4; if (y + h > vr.height - 8) y = Math.max(8, ar.top - vr.top - h - 4); el.style.left = x + 'px'; el.style.top = y + 'px';
    const away = e => { if (!el.contains(e.target)) closePop(); }; setTimeout(() => doc0.addEventListener('pointerdown', away, true), 0);
    el.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { closePop(); items[+b.dataset.i].fn(); } };
    st.pop = { el, off: () => doc0.removeEventListener('pointerdown', away, true) };
  }
  function radioDialog(title, options, cur, cb) {
    openCard('<h3 style="margin-bottom:8px">' + esc(title) + '</h3><div class="mx-cbody">' + options.map((o, i) => '<button class="mx-radio' + (String(o.v) === String(cur) ? ' mx-on' : '') + '" data-ri="' + i + '"><i></i><span>' + esc(o.l) + '</span></button>').join('') + '</div>', { noFoot: true, onclick: e => { const b = e.target.closest('[data-ri]'); if (!b) return; closeCard(); cb(options[+b.dataset.ri].v); } });
  }
  function inputDialog(title, value, cb, o) {
    o = o || {}; openCard('<h3>' + esc(title) + '</h3><input class="mx-input" id="mxIn" type="' + (o.type || 'text') + '" value="' + esc(value) + '" ' + (o.pin ? 'inputmode="numeric" maxlength="8" autocomplete="off"' : '') + '>' + (o.pin2 ? '<input class="mx-input" id="mxIn2" type="password" placeholder="Repeat PIN" inputmode="numeric" maxlength="8">' : ''), { okLabel: o.ok || 'OK', ok: () => { const r = cb($('#mxIn').value, $('#mxIn2')?.value); return r; } });
    setTimeout(() => { const i = $('#mxIn'); i?.focus(); i?.select?.(); }, 260);
  }
  const confirmDialog = (title, text, okLabel, fn) => openCard('<h3>' + esc(title) + '</h3>' + (text ? '<p style="margin-top:10px;color:#c7c9ce;font-size:14px;line-height:1.5">' + esc(text) + '</p>' : ''), { okLabel, ok: () => { fn(); } });

  /* ───────── import ───────── */
  function pick(accept, multiple, dir, cb) {
    const i = doc0.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = !!multiple; if (dir) { i.setAttribute('webkitdirectory', ''); i.setAttribute('directory', ''); }
    i.style.cssText = 'position:fixed;left:-9999px;opacity:0'; doc0.body.appendChild(i); i.onchange = () => { const f = Array.from(i.files || []); i.remove(); if (f.length) cb(f); }; i.addEventListener('cancel', () => i.remove()); i.click();
  }
  function probe(file) {
    return new Promise(res => {
      const kind = M.kindOf(file.name, file.type); const u = URL.createObjectURL(file); const v = doc0.createElement(kind === 'audio' ? 'audio' : 'video'); v.preload = 'metadata'; v.muted = true; v.playsInline = true; let done = false;
      const fin = o => { if (done) return; done = true; URL.revokeObjectURL(u); v.removeAttribute('src'); v.load?.(); res(o); }; const base = { kind, duration: 0, w: 0, h: 0, thumb: '' };
      const t = setTimeout(() => fin(base), 9000); v.onerror = () => { clearTimeout(t); fin(base); };
      v.onloadedmetadata = () => { base.duration = isFinite(v.duration) ? v.duration : 0; base.w = v.videoWidth || 0; base.h = v.videoHeight || 0; if (kind === 'audio') { clearTimeout(t); fin(base); return; } try { v.currentTime = Math.min(1, (v.duration || 2) * 0.1); } catch (_) { clearTimeout(t); fin(base); } };
      v.onseeked = () => { clearTimeout(t); try { const s = Math.min(1, 360 / Math.max(v.videoWidth, 1)); const c = doc0.createElement('canvas'); c.width = Math.max(2, Math.round(v.videoWidth * s)); c.height = Math.max(2, Math.round(v.videoHeight * s)); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); base.thumb = c.toDataURL('image/jpeg', 0.7); } catch (_) {} fin(base); };
      v.src = u;
    });
  }
  async function importFiles(files) {
    files = files.filter(f => /^(video|audio)\//.test(f.type) || /\.(mp4|mkv|webm|mov|avi|3gp|m4v|ogv|mp3|m4a|aac|wav|ogg|flac|opus|wma)$/i.test(f.name)); if (!files.length) return toast('No media files found');
    let added = 0, failed = 0, n = 0; for (const f of files) {
      n++; toast('Adding ' + n + ' of ' + files.length + '…', { ms: 60000 }); const folder = M.folderOf(f);
      if (LIB.some(i => !i.deleted && i.name === f.name && i.size === f.size && i.folder === folder)) continue;
      const meta = await probe(f); const rec = { id: M.uid('m'), name: f.name, folder, size: f.size, mtime: f.lastModified || Date.now(), added: Date.now(), type: f.type, blob: f, ...meta };
      try { await dbPut(rec); LIB.push(rec); added++; } catch (_) { failed++; }
    }
    toast(failed ? (added ? 'Added ' + M.plural(added, 'file') + '; ' : '') + failed + ' could not be saved. Check storage and try again.' : added ? 'Added ' + M.plural(added, 'file') : 'Already in your library'); refresh();
  }
  const addMenu = anchor => popover(anchor, [{ label: 'Add videos', fn: () => pick('video/*,audio/*,.mkv,.avi,.flac', true, false, importFiles) }, { label: 'Add a folder', fn: () => pick('', true, true, importFiles) }]);

  /* ───────── home ───────── */
  const home = SCREENS.home;
  function sortedFolders() { const g = M.groupFolders(visible().filter(i => i.kind === 'video'), { newDays: S.settings.newPeriod }); return M.sortFolders(g, S.settings.sort, S.settings.dir); }
  const lastItem = () => { for (const id of S.recents) { const i = byId(id); if (i && !i.deleted) return i; } return null; };
  function folderCell(f) {
    const g = f.icon !== 'plain' ? '<span class="mx-fg">' + ic(f.icon) + '</span>' : '';
    const cur = lastItem() && lastItem().folder === f.name;
    return '<button class="mx-fo" data-folder="' + esc(f.name) + '"><div class="mx-fi">' + folderSvg + g + (f.newCount ? '<span class="mx-badge">' + f.newCount + '</span>' : '') + '</div><div><div class="mx-fn' + (cur ? ' mx-cur' : '') + '">' + esc(f.name) + '</div><div class="mx-fc">' + M.plural(f.count, 'video') + '</div></div></button>';
  }
  const QA = [['all', 'All', 'c-all', 'discover'], ['fm', 'File Manager', 'c-fm', 'fileman'], ['playlist', 'My Playlist', 'c-pl', 'playlists'], ['music', 'Music Player', 'c-mu', 'music'], ['cleaner', 'Cleaner', 'c-cl', 'cleaner'], ['lock', 'Privacy', 'c-pr', 'privacy'], ['bin', 'Recycle Bin', 'c-rb', 'bin'], ['shirt', 'App Theme', 'c-th', 'theme']];
  const qaHtml = () => '<div class="mx-qa">' + QA.map(q => '<button class="mx-q" data-qa="' + q[3] + '"><i class="' + q[2] + '">' + ic(q[0]) + (q[0] === 'fm' ? '<b></b>' : '') + '</i>' + q[1] + '</button>').join('') + '</div>';
  function histHtml() {
    if (!S.settings.localHistory) return ''; const items = S.recents.map(byId).filter(i => i && !i.deleted && !privateIds().has(i.id)); if (!items.length) return '';
    return '<div class="mx-hist"><h3><span>Local History</span>' + ic('chev') + '</h3><div class="mx-hrow">' + items.map(i => { const h = S.history[i.id]; const p = h && i.duration ? Math.min(100, h.pos / i.duration * 100) : 0; return '<button class="mx-hc" data-play="' + i.id + '">' + (i.thumb ? '<img alt="" src="' + i.thumb + '">' : '') + '<em>' + M.fmtClock(i.duration) + '</em>' + (p ? '<u style="width:' + p + '%"></u>' : '') + '</button>'; }).join('') + '</div></div>';
  }
  function emptyHtml() { return '<div class="mx-empty"><b>No videos yet</b>Add videos or a whole folder from this device to start watching.<br>Imported media is stored locally and is not included in backups.<br><button class="mx-btn" data-act="add">Add videos</button><button class="mx-btn mx-ghost" data-act="addfolder">Add a folder</button></div>'; }
  function renderHome() {
    const tab = st.tab; const nav = '<div class="mx-nav">' + [['local', 'Local', 'folderTab'], ['video', 'Video', 'videoTab'], ['search', 'Search', 'searchTab']].map(t => '<button data-tab="' + t[0] + '" class="' + (tab === t[0] ? 'mx-on' : '') + '">' + ic(t[2]) + t[1] + '</button>').join('') + '</div>';
    let body = '', head;
    if (tab === 'search') {
      head = '<div class="mx-bar"><div style="flex:1;display:flex;align-items:center;gap:10px;background:#1c1d20;border-radius:22px;padding:0 14px;height:44px">' + ic('search').replace('<svg', '<svg width="20" height="20" style="width:20px;height:20px;color:#9b9ea3"') + '<input id="mxQ" placeholder="Search videos" autocomplete="off" value="' + esc(st.q) + '" style="flex:1;min-width:0;background:none;border:0;outline:0;color:inherit;font:inherit;font-size:16px;-webkit-user-select:text;user-select:text"></div></div>';
      const res = M.search(visible(), st.q); body = st.q ? (res.length ? vgridHtml(res, 'list') : '<div class="mx-empty">No results for “' + esc(st.q) + '”</div>') : '<div class="mx-empty">Type to search your library.</div>';
    } else if (tab === 'video') {
      head = '<div class="mx-bar"><h1>Videos</h1><button class="mx-ib" data-act="add" aria-label="Add videos">' + ic('more').replace('<svg', '<svg style="transform:rotate(90deg)"') + '</button><button class="mx-ib" data-act="search2" aria-label="Search">' + ic('search') + '</button><button class="mx-ib" data-act="view" aria-label="View">' + ic('layout') + '</button><button class="mx-avatar" data-act="me" aria-label="Profile"></button></div>';
      const list = sortedVideos(visible().filter(i => i.kind === 'video')); body = list.length ? vgridHtml(list, S.settings.layout) : emptyHtml();
    } else {
      head = '<div class="mx-bar"><h1>Folders</h1><button class="mx-ib" data-act="add" aria-label="Add videos">' + ic('more').replace('<svg', '<svg style="transform:rotate(90deg)"') + '</button><button class="mx-ib" data-act="search2" aria-label="Search">' + ic('search') + '</button><button class="mx-ib" data-act="view" aria-label="View">' + ic('layout') + '</button><button class="mx-avatar" data-act="me" aria-label="Profile"></button></div>';
      const vis = visible().filter(i => i.kind === 'video' || S.settings.viewMode === 'all');
      if (S.settings.viewMode === 'files') { body = qaHtml() + histHtml() + (vis.length ? vgridHtml(sortedVideos(vis), S.settings.layout) : emptyHtml()); }
      else { const f = sortedFolders().filter(x => x.items.some(i => i.kind === 'video') || S.settings.viewMode === 'all'); body = qaHtml() + histHtml() + (f.length ? '<div class="mx-folders' + (S.settings.layout === 'list' ? ' mx-list' : '') + '">' + f.map(folderCell).join('') + '</div>' : emptyHtml()); }
    }
    home.innerHTML = head + '<div class="mx-scroll" id="mxHScroll">' + body + '</div>' + (S.settings.floatButton && lastItem() && tab !== 'search' ? '<button class="mx-fab" data-act="resume" aria-label="Play last video">' + ic('play') + '</button>' : '') + miniHtml() + nav;
    if (tab === 'search') { const q = $('#mxQ'); q.oninput = () => { st.q = q.value; const pos = q.selectionStart; renderHome(); const n = $('#mxQ'); n.focus(); n.setSelectionRange(pos, pos); }; }
  }
  function sortedVideos(list) { return M.sortItems(list, S.settings.sort, S.settings.dir, S.history); }
  function vcell(i, layout) {
    const f = S.settings.fields; const h = S.history[i.id]; const isNew = M.isNew(i, S.settings.newPeriod); const cur = lastItem() && lastItem().id === i.id; const p = h && i.duration && !h.done ? Math.min(100, h.pos / i.duration * 100) : 0;
    const meta = [f.res && i.w ? i.w + 'x' + i.h : '', f.size ? M.fmtSize(i.size) : '', f.date ? M.fmtDate(i.mtime).split(' at ')[0] : '', f.played && h ? 'Played ' + M.fmtClock(h.pos) : '', f.fps && i.fps ? i.fps + ' fps' : '', f.path ? i.folder : ''].filter(Boolean);
    const thumb = '<div class="mx-th">' + (isNew ? '<span class="mx-new">NEW</span>' : '') + '<span class="mx-pick' + (st.picked.has(i.id) ? ' mx-on' : '') + '">' + (st.picked.has(i.id) ? ic('check') : '') + '</span>' + (f.thumb && i.thumb ? '<img alt="" loading="lazy" src="' + i.thumb + '">' : (i.kind === 'audio' ? ic('music') : ic('videoTab'))) + (f.length ? '<em>' + M.fmtClock(i.duration) + '</em>' : '') + (p ? '<div class="mx-pbar"><u style="width:' + p + '%"></u></div>' : '') + '</div>';
    const name = esc(f.ext ? i.name : M.stripExt(i.name));
    const info = '<div class="mx-vn"><span class="' + (cur ? 'mx-cur' : '') + '">' + name + '</span><button data-menu="' + i.id + '" aria-label="More">' + ic('more') + '</button></div>' + (meta.length ? '<div class="mx-meta">' + meta.map(esc).join('<span>·</span>') + '</div>' : '');
    return '<div class="mx-vc' + (st.picked.has(i.id) ? ' mx-picked' : '') + '" data-vid="' + i.id + '">' + thumb + (layout === 'list' ? '<div>' + info + '</div>' : info) + '</div>';
  }
  const vgridHtml = (list, layout) => '<div class="' + (layout === 'list' ? 'mx-vlist' : 'mx-vgrid') + (st.selecting ? ' mx-selecting' : '') + '">' + list.map(i => vcell(i, layout)).join('') + '</div>';
  const miniHtml = () => (window.MxProPlayer?.mini ? window.MxProPlayer.mini() : '');
  const refresh = () => { if (st.screen === 'home') renderHome(); else if (st.screen === 'browse') renderBrowse(); };

  /* home interactions */
  home.addEventListener('click', e => {
    const t = e.target;
    const tab = t.closest('[data-tab]'); if (tab) { st.tab = tab.dataset.tab; st.q = ''; renderHome(); if (st.tab === 'search') setTimeout(() => $('#mxQ')?.focus(), 80); return; }
    const a = t.closest('[data-act]'); if (a) { const k = a.dataset.act; if (k === 'add') addMenu(a); if (k === 'addfolder') pick('', true, true, importFiles); if (k === 'view') viewSheet(); if (k === 'search2') { st.tab = 'search'; renderHome(); setTimeout(() => $('#mxQ')?.focus(), 80); } if (k === 'me') meMenu(a); if (k === 'resume') { const i = lastItem(); if (i) playList(visible().filter(x => x.folder === i.folder && x.kind === i.kind), i.id, { resume: true }); } return; }
    const q = t.closest('[data-qa]'); if (q) return quick(q.dataset.qa);
    const f = t.closest('[data-folder]'); if (f) return openFolder(f.dataset.folder);
    const m = t.closest('[data-menu]'); if (m) return itemMenu(m, byId(m.dataset.menu));
    const p = t.closest('[data-play]'); if (p) { const i = byId(p.dataset.play); return playList(visible().filter(x => x.folder === i.folder && x.kind === i.kind), i.id, { resume: true }); }
    const v = t.closest('[data-vid]'); if (v) return vidTap(v.dataset.vid, home.querySelector('.mx-vgrid,.mx-vlist') ? currentList() : []);
    if (t.closest('.mx-hist h3')) { const first = S.recents.map(byId).filter(Boolean); if (first[0]) playList(first, first[0].id, { resume: true }); }
    if (t.closest('[data-mini]')) window.MxProPlayer?.miniAction(t.closest('[data-mini]').dataset.mini);
  });
  function currentList() { if (st.tab === 'search') return M.search(visible(), st.q); if (st.tab === 'video') return sortedVideos(visible().filter(i => i.kind === 'video')); return sortedVideos(visible().filter(i => i.kind === 'video' || S.settings.viewMode === 'all')); }
  function vidTap(id, list) {
    if (st.selecting) { st.picked.has(id) ? st.picked.delete(id) : st.picked.add(id); hap(); refresh(); updateSel(); return; }
    playList(list.length ? list : [byId(id)], id, { resume: true });
  }
  /* long press → selection mode */
  let lp = null;
  function bindLongPress(root) {
    root.addEventListener('pointerdown', e => { const v = e.target.closest('[data-vid]'); if (!v || e.target.closest('[data-menu]')) return; lp = { id: v.dataset.vid, x: e.clientX, y: e.clientY, t: setTimeout(() => { hap(); lp.fired = true; st.selecting = true; st.picked = new Set([lp.id]); refresh(); updateSel(); }, 480) }; });
    root.addEventListener('pointermove', e => { if (lp && !lp.fired && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 9) { clearTimeout(lp.t); lp = null; } });
    ['pointerup', 'pointercancel'].forEach(ev => root.addEventListener(ev, () => { if (lp) { clearTimeout(lp.t); if (lp.fired) { const x = lp; setTimeout(() => { if (lp === x) lp = null; }, 0); } else lp = null; } }));
    root.addEventListener('click', e => { if (lp && lp.fired) { e.stopPropagation(); e.preventDefault(); lp = null; } }, true);
  }
  bindLongPress(home); bindLongPress($('#mxBrowse'));
  function updateSel() {
    let bar = $('#mxSelBar'); if (!st.selecting) { bar?.remove(); return; }
    if (!bar) { bar = doc0.createElement('div'); bar.id = 'mxSelBar'; bar.style.cssText = 'position:absolute;left:0;right:0;bottom:0;background:#1d1f23;z-index:30;display:flex;justify-content:space-around;padding:10px 6px calc(env(safe-area-inset-bottom,0px) + 10px);font-size:11.5px;animation:mx-up .2s'; view.appendChild(bar); bar.onclick = selAction; }
    bar.innerHTML = '<button data-s="x" style="width:70px">' + ic('close').replace('<svg', '<svg style="margin:0 auto 4px;width:24px;height:24px"') + st.picked.size + ' selected</button><button data-s="play" style="width:60px">' + ic('play').replace('<svg', '<svg style="margin:0 auto 4px;width:24px;height:24px"') + 'Play</button><button data-s="pl" style="width:70px">' + ic('playlist').replace('<svg', '<svg style="margin:0 auto 4px;width:24px;height:24px"') + 'Playlist</button><button data-s="del" style="width:60px;color:#ff6b7f">' + ic('bin').replace('<svg', '<svg style="margin:0 auto 4px;width:24px;height:24px"') + 'Delete</button>';
  }
  function exitSel() { st.selecting = false; st.picked.clear(); updateSel(); refresh(); }
  function selAction(e) {
    const b = e.target.closest('[data-s]'); if (!b) return; const items = [...st.picked].map(byId).filter(Boolean); const k = b.dataset.s;
    if (k === 'x') return exitSel(); if (!items.length) return toast('Select at least one video');
    if (k === 'play') { exitSel(); return playList(items, items[0].id, {}); }
    if (k === 'pl') return addToPlaylist(items, () => exitSel());
    if (k === 'del') return confirmDialog('Delete ' + M.plural(items.length, 'file') + '?', 'They stay in the Recycle Bin for 30 days.', 'Delete', () => { trash(items); exitSel(); });
  }

  /* item menu / actions */
  function itemMenu(anchor, i) {
    if (!i) return; const edit = S.settings.allowEdit;
    popover(anchor, [{ label: 'Play', fn: () => playList(currentList().length ? currentList() : [i], i.id, { resume: true }) }, { label: S.favourites.includes(i.id) ? 'Remove from favourites' : 'Add to favourites', fn: () => { toggleFav(i.id); refresh(); } }, { label: 'Add to playlist', fn: () => addToPlaylist([i]) }, { label: 'Move to Privacy', fn: () => toPrivate([i]) }, { label: 'Share', fn: () => shareItem(i) }, { label: 'Information', fn: () => window.MxProPlayer?.info(i) }].concat(edit ? [{ label: 'Rename', fn: () => renameItem(i) }, { label: 'Delete', cls: 'mx-red', fn: () => confirmDialog('Delete “' + i.name + '”?', 'It stays in the Recycle Bin for 30 days.', 'Delete', () => trash([i])) }] : []));
  }
  const toggleFav = id => { const k = S.favourites.indexOf(id); k >= 0 ? S.favourites.splice(k, 1) : S.favourites.push(id); save(); };
  function renameItem(i) { inputDialog('Rename', M.stripExt(i.name), v => { v = v.trim().replace(/[\\/]/g, ''); if (!v) return false; const previous = i.name; i.name = v + (previous.match(/\.[a-z0-9]{2,4}$/i) || [''])[0]; dbPut(i).then(() => { refresh(); toast('Renamed'); }).catch(() => { i.name = previous; refresh(); toast('Could not rename file'); }); }); }
  async function trash(items) {
    const now = Date.now(); let moved = 0, failed = 0;
    for (const i of items.filter(Boolean)) {
      const previous = i.deleted; i.deleted = now;
      try { await dbPut(i); moved++; } catch (_) { if (previous === undefined) delete i.deleted; else i.deleted = previous; failed++; }
    }
    refresh(); toast(failed ? failed + ' could not be moved to Recycle Bin' : M.plural(moved, 'file') + ' moved to Recycle Bin');
  }
  async function shareItem(i) { try { const f = new File([i.blob], i.name, { type: i.type || 'video/mp4' }); if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f] }); return; } } catch (e) { if (e?.name === 'AbortError') return; } const a = doc0.createElement('a'); a.href = blobUrl(i); a.download = i.name; doc0.body.appendChild(a); a.click(); a.remove(); toast('Saved a copy'); }
  function addToPlaylist(items, done) {
    const pls = S.playlists; openSheet('<h3>Add to playlist</h3>' + pls.map(p => '<button class="mx-radio" data-pl="' + p.id + '"><i></i><span>' + esc(p.name) + ' · ' + p.ids.length + '</span></button>').join('') + '<button class="mx-radio" data-pl="*" style="color:var(--mx-link)"><i style="border-style:dashed"></i><span>New playlist</span></button>', { onclick: e => { const b = e.target.closest('[data-pl]'); if (!b) return; closeSheet(); const put = pl => { items.forEach(i => { if (!pl.ids.includes(i.id)) pl.ids.push(i.id); }); save(); toast('Added to ' + pl.name); done?.(); }; if (b.dataset.pl === '*') setTimeout(() => inputDialog('New playlist', '', v => { v = v.trim(); if (!v) return false; const pl = { id: M.uid('p'), name: v.slice(0, 60), ids: [] }; S.playlists.push(pl); put(pl); }), 260); else put(pls.find(p => p.id === b.dataset.pl)); } });
  }
  async function hashPin(pin, saltHex, iter) { const enc = new TextEncoder(); const key = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']); const salt = new Uint8Array((saltHex.match(/.{2}/g) || []).map(h => parseInt(h, 16))); const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, key, 256); return Array.from(new Uint8Array(bits)).map(b => (b < 16 ? '0' : '') + b.toString(16)).join(''); }
  function askPin(title, ok) { if (!S.privacy.pin) return setupPin(ok); inputDialog(title, '', async v => { const p = S.privacy.pin; if ((await hashPin(v, p.salt, p.iter)) === p.hash) { ok(); } else toast('Wrong PIN'); }, { type: 'password', pin: true }); }
  function setupPin(ok) { if (!crypto?.subtle) return toast('Privacy needs a secure context'); inputDialog('Set a PIN (4-8 digits)', '', async (a, b) => { if (!/^\d{4,8}$/.test(a)) { toast('Use 4 to 8 digits'); return false; } if (a !== b) { toast('The PINs do not match'); return false; } const salt = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(x => (x < 16 ? '0' : '') + x.toString(16)).join(''); S.privacy.pin = { salt, iter: 100000, hash: await hashPin(a, salt, 100000) }; save(); ok(); }, { type: 'password', pin: true, pin2: true, ok: 'Save' }); }
  function toPrivate(items) { const go = () => { items.forEach(i => { if (!S.privacy.ids.includes(i.id)) S.privacy.ids.push(i.id); }); save(); refresh(); toast('Moved to Privacy'); }; S.privacy.pin ? go() : setupPin(go); }

  /* ───────── browse screen (folder / playlist / music / bin / privacy / files) ───────── */
  const br = SCREENS.browse;
  function openBrowse(cfg) { st.browse = cfg; st.q = ''; renderBrowse(); go('browse', 'home'); }
  function openFolder(name) { openBrowse({ kind: 'folder', title: name, get items() { return visible().filter(i => i.folder === name && i.kind === 'video'); } }); }
  function renderBrowse() {
    const c = st.browse; if (!c) return; const items = c.items; const layout = c.layout || S.settings.layout;
    const bar = '<div class="mx-bar mx-back"><button class="mx-ib" data-b="back" aria-label="Back">' + ic('back') + '</button><h1>' + esc(c.title) + '</h1>' + (c.kind === 'folder' ? '<button class="mx-ib" data-b="add" aria-label="Add">' + ic('more').replace('<svg', '<svg style="transform:rotate(90deg)"') + '</button><button class="mx-ib" data-b="search" aria-label="Search">' + ic('search') + '</button><button class="mx-ib" data-b="view" aria-label="View">' + ic('layout') + '</button><button class="mx-avatar" data-b="me" aria-label="Profile"></button>' : (c.kind === 'bin' && items.length ? '<button class="mx-ib" data-b="empty" aria-label="Empty">' + ic('bin') + '</button>' : '')) + '</div>';
    let body; if (c.kind === 'bin') body = items.length ? '<div class="mx-vlist">' + items.map(i => '<div class="mx-vc" data-bin="' + i.id + '"><div class="mx-th">' + (i.thumb ? '<img alt="" src="' + i.thumb + '">' : ic('videoTab')) + '<em>' + M.fmtClock(i.duration) + '</em></div><div><div class="mx-vn"><span>' + esc(i.name) + '</span></div><div class="mx-meta">' + M.fmtSize(i.size) + '</div><div style="margin-top:8px;display:flex;gap:10px"><button class="mx-btn mx-ghost" style="margin:0;padding:7px 16px" data-b="restore" data-id="' + i.id + '">Restore</button><button class="mx-btn mx-ghost" style="margin:0;padding:7px 16px;color:#ff6b7f" data-b="purge" data-id="' + i.id + '">Delete</button></div></div></div>').join('') + '</div>' : '<div class="mx-empty"><b>Recycle Bin is empty</b>Deleted videos stay here for 30 days.</div>';
    else { const list = c.kind === 'folder' ? sortedVideos(items) : items; body = list.length ? vgridHtml(list, layout) : '<div class="mx-empty"><b>' + esc(c.empty || 'Nothing here') + '</b>' + esc(c.emptySub || '') + '</div>'; }
    const extra = c.kind === 'playlist' && items.length ? '<div style="padding:10px 16px 0"><button class="mx-btn" data-b="playall" style="margin:0">' + ic('play').replace('<svg', '<svg style="width:18px;height:18px;fill:#fff;stroke:none"') + 'Play all</button></div>' : '';
    br.innerHTML = bar + '<div class="mx-scroll">' + extra + body + '</div>' + miniHtml();
    st.browseList = c.kind === 'bin' ? [] : (c.kind === 'folder' ? sortedVideos(items) : items);
  }
  br.addEventListener('click', e => {
    const t = e.target; const b = t.closest('[data-b]');
    if (b) { const k = b.dataset.b; if (k === 'back') return backBrowse(); if (k === 'add') return addMenu(b); if (k === 'view') return viewSheet(); if (k === 'me') return meMenu(b); if (k === 'search') { st.tab = 'search'; backBrowse(); renderHome(); setTimeout(() => $('#mxQ')?.focus(), 120); return; }
      if (k === 'playall') return playList(st.browse.items, st.browse.items[0].id, {});
      if (k === 'restore') { const i = byId(b.dataset.id); if (!i) return; const previous = i.deleted; delete i.deleted; dbPut(i).then(() => { renderBrowse(); toast('Restored'); }).catch(() => { i.deleted = previous; renderBrowse(); toast('Could not restore file'); }); return; }
      if (k === 'purge') return confirmDialog('Delete forever?', 'This cannot be undone.', 'Delete', () => purge([byId(b.dataset.id)]));
      if (k === 'empty') return confirmDialog('Empty Recycle Bin?', 'All files in it will be deleted forever.', 'Delete', () => purge(st.browse.items)); }
    const m = t.closest('[data-menu]'); if (m) return itemMenu(m, byId(m.dataset.menu));
    const v = t.closest('[data-vid]'); if (v) vidTap(v.dataset.vid, st.browseList);
    if (t.closest('[data-mini]')) window.MxProPlayer?.miniAction(t.closest('[data-mini]').dataset.mini);
  });
  async function purge(items) {
    let removed = 0, failed = 0;
    for (const i of items.filter(Boolean)) {
      try { await dbDel(i.id); } catch (_) { failed++; continue; }
      const u = urlCache.get(i.id); if (u) { URL.revokeObjectURL(u); urlCache.delete(i.id); }
      LIB = LIB.filter(x => x !== i); delete S.history[i.id]; S.recents = S.recents.filter(x => x !== i.id);
      S.favourites = S.favourites.filter(x => x !== i.id); S.playlists.forEach(p => { p.ids = p.ids.filter(x => x !== i.id); }); removed++;
    }
    if (removed) save(); refresh(); renderBrowse();
    toast(failed ? failed + ' could not be deleted; the files remain in the library' : 'Deleted');
  }
  function backBrowse() { if (st.selecting) exitSel(); go('home'); renderHome(); }

  /* ───────── quick access ───────── */
  function quick(k) {
    if (k === 'discover') return discover();
    if (k === 'fileman') return openBrowse({ kind: 'files', title: 'File Manager', get items() { return sortedVideos(visible()); }, empty: 'No files', layout: 'list' });
    if (k === 'playlists') return playlistsScreen();
    if (k === 'music') return openBrowse({ kind: 'music', title: 'Music Player', get items() { return sortedVideos(visible().filter(i => i.kind === 'audio')); }, empty: 'No music yet', emptySub: 'Add audio files with the ⋮ button on the Local tab.', layout: 'list' });
    if (k === 'cleaner') return cleaner();
    if (k === 'privacy') return askPin(S.privacy.pin ? 'Enter your PIN' : 'Set a PIN', () => openBrowse({ kind: 'privacy', title: 'Privacy', get items() { return LIB.filter(i => !i.deleted && privateIds().has(i.id)); }, empty: 'Nothing private yet', emptySub: 'Use “Move to Privacy” in a video’s ⋮ menu.', layout: 'list' }));
    if (k === 'bin') return openBrowse({ kind: 'bin', title: 'Recycle Bin', get items() { return LIB.filter(i => i.deleted); } });
    if (k === 'theme') return themeSheet();
  }
  function discover() {
    const q = (k, name, cls, act) => '<button class="mx-q" data-qa="' + act + '"><i class="' + cls + '">' + ic(k) + '</i>' + name + '</button>';
    openSheet('<div class="mx-disc"><h3 style="text-align:center">Discover More Features</h3><h4>Quick Access</h4><div class="mx-qrow">' + q('playlist', 'My Playlist', 'c-pl', 'playlists') + q('music', 'Music Player', 'c-mu', 'music') + q('lock', 'Privacy', 'c-pr', 'privacy') + q('bin', 'Recycle Bin', 'c-rb', 'bin') + '</div><h4>File Management</h4><div class="mx-qrow">' + q('cleaner', 'Cleaner', 'c-cl', 'cleaner') + q('fm', 'File Manager', 'c-fm', 'fileman') + '</div><h4>More</h4><div class="mx-qrow">' + q('shirt', 'App Theme', 'c-th', 'theme') + '</div></div>', { onclick: e => { const b = e.target.closest('[data-qa]'); if (b) { closeSheet(); setTimeout(() => quick(b.dataset.qa), 200); } } });
  }
  function themeSheet() { radioDialog('App Theme', [{ v: 'dark', l: 'Dark' }, { v: 'light', l: 'Light' }], S.settings.theme, v => { S.settings.theme = v; save(); applyTheme(); }); }
  const applyTheme = () => view.classList.toggle('mx-light', S.settings.theme === 'light');
  const pageScr = SCREENS.page;
  function playlistsScreen() {
    const render = () => { pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-p="back">' + ic('back') + '</button><h1>My Playlist</h1><button class="mx-ib" data-p="new" aria-label="New playlist">' + ic('more').replace('<svg', '<svg style="transform:rotate(90deg)"').replace(/<circle[^>]*\/>/g, '').replace('</svg>', '<path d="M12 5v14M5 12h14"/></svg>') + '</button></div><div class="mx-scroll">' + (S.playlists.length ? S.playlists.map(p => '<div class="mx-row" data-pl="' + p.id + '"><div><b>' + esc(p.name) + '</b><small>' + M.plural(p.ids.filter(id => byId(id) && !byId(id).deleted).length, 'item') + '</small></div><button class="mx-ib" data-p="del" data-id="' + p.id + '" aria-label="Delete playlist">' + ic('bin') + '</button></div>').join('') : '<div class="mx-empty"><b>No playlists</b>Create one with the + button, then add videos from a video’s ⋮ menu.</div>') + '</div>'; };
    render(); go('page', 'home'); st.pageBack = () => { go('home'); renderHome(); };
    pageScr.onclick = e => { const p = e.target.closest('[data-p]'); if (p) { const k = p.dataset.p; if (k === 'back') return st.pageBack(); if (k === 'new') return inputDialog('New playlist', '', v => { v = v.trim(); if (!v) return false; S.playlists.push({ id: M.uid('p'), name: v.slice(0, 60), ids: [] }); save(); render(); }); if (k === 'del') return confirmDialog('Delete playlist?', '', 'Delete', () => { S.playlists = S.playlists.filter(x => x.id !== p.dataset.id); save(); render(); }); return; }
      const r = e.target.closest('[data-pl]'); if (r) { const pl = S.playlists.find(x => x.id === r.dataset.pl); openBrowse({ kind: 'playlist', title: pl.name, get items() { return pl.ids.map(byId).filter(i => i && !i.deleted); }, empty: 'Empty playlist', emptySub: 'Add videos from their ⋮ menu.', layout: 'list' }); } };
  }
  function cleaner() {
    const render = () => { const all = LIB, used = all.reduce((s, i) => s + (i.size || 0), 0), bin = all.filter(i => i.deleted).reduce((s, i) => s + (i.size || 0), 0), thumbs = all.filter(i => i.thumb).length; const big = all.filter(i => !i.deleted).sort((a, b) => b.size - a.size).slice(0, 8);
      pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-p="back">' + ic('back') + '</button><h1>Cleaner</h1></div><div class="mx-scroll"><div class="mx-row"><div><b>Library size</b><small>' + M.fmtSize(used) + ' in ' + M.plural(all.filter(i => !i.deleted).length, 'file') + '</small></div></div><button class="mx-row" data-p="bin"><div><b>Empty Recycle Bin</b><small>' + M.fmtSize(bin) + ' can be freed</small></div></button><button class="mx-row" data-p="thumbs"><div><b>Clear thumbnail cache</b><small>' + M.plural(thumbs, 'thumbnail') + ' will be generated again</small></div></button><div class="mx-sp"><div class="mx-hd">Largest files</div>' + (big.length ? big.map(i => '<div class="mx-row"><div><b style="word-break:break-all">' + esc(i.name) + '</b><small>' + M.fmtSize(i.size) + ' · ' + esc(i.folder) + '</small></div><button class="mx-ib" data-p="del" data-id="' + i.id + '" aria-label="Delete">' + ic('bin') + '</button></div>').join('') : '<div class="mx-empty">Nothing to clean.</div>') + '</div></div>'; };
    render(); go('page', 'home'); st.pageBack = () => { go('home'); renderHome(); };
    pageScr.onclick = e => { const p = e.target.closest('[data-p]'); if (!p) return; const k = p.dataset.p; if (k === 'back') return st.pageBack(); if (k === 'bin') return confirmDialog('Empty Recycle Bin?', '', 'Delete', async () => { await purge(LIB.filter(i => i.deleted)); render(); }); if (k === 'thumbs') return clearThumbs().then(render); if (k === 'del') return confirmDialog('Delete this file?', 'It will go to the Recycle Bin.', 'Delete', () => { trash([byId(p.dataset.id)]); render(); }); };
  }
  async function clearThumbs() { for (const i of LIB) if (i.thumb) { i.thumb = ''; await dbPut(i); } toast('Thumbnail cache cleared'); refresh(); }
  function meMenu(anchor) { popover(anchor, [{ label: 'Settings', fn: openSettings }, { label: 'App Theme', fn: themeSheet }, { label: 'Add videos', fn: () => pick('video/*,audio/*,.mkv', true, false, importFiles) }]); }

  /* ───────── view sheet (View Mode · Layout · Sort · Fields · Advanced) ───────── */
  function viewSheet() {
    const s = S.settings; const draft = { viewMode: s.viewMode, layout: s.layout, sort: s.sort, dir: s.dir, fields: Object.assign({}, s.fields), open: '' };
    const opt = (cls, key, val, ico, label) => '<button class="mx-opt' + (draft[key] === val ? ' mx-on' : '') + '" data-' + cls + '="' + val + '">' + ic(ico) + label + '</button>';
    const SORTS = [['title', 'Title', 'title'], ['date', 'Date', 'date'], ['played', 'Played time', 'played'], ['status', 'Status', 'status'], ['length', 'Length', 'length'], ['size', 'Size', 'size'], ['resolution', 'Resolution', 'resolution'], ['path', 'Path', 'path'], ['framerate', 'Frame rate', 'fps'], ['type', 'Type', 'type']];
    const FIELDS = [['thumb', 'Thumbnail'], ['length', 'Length'], ['ext', 'File extension'], ['played', 'Played time'], ['res', 'Resolution'], ['fps', 'Frame rate'], ['path', 'Path'], ['size', 'Size'], ['date', 'Date']];
    const html = () => '<div class="mx-sh-t"><span>View Mode</span><span style="margin-right:34%">Layout</span></div><div class="mx-vm">' + opt('vm', 'viewMode', 'all', 'allf', 'All folders') + opt('vm', 'viewMode', 'files', 'files', 'Files') + opt('vm', 'viewMode', 'folders', 'foldersI', 'Folders') + '<span class="mx-sep"></span>' + opt('ly', 'layout', 'list', 'listL', 'List') + opt('ly', 'layout', 'grid', 'gridL', 'Grid') + '</div>' +
      '<div class="mx-sec">Sort</div><div class="mx-sort">' + SORTS.map(x => '<button class="mx-opt' + (draft.sort === x[0] ? ' mx-on' : '') + '" data-so="' + x[0] + '">' + ic(x[2]) + x[1] + '</button>').join('') + '</div>' +
      '<div class="mx-seg"><button data-di="asc" class="' + (draft.dir === 'asc' ? 'mx-on' : '') + '">' + ic('asc') + 'Ascending</button><button data-di="desc" class="' + (draft.dir === 'desc' ? 'mx-on' : '') + '">' + ic('desc') + 'Descending</button></div>' +
      '<button class="mx-fold' + (draft.open === 'fields' ? ' mx-open' : '') + '" data-fo="fields">Fields' + ic('down') + '</button>' + (draft.open === 'fields' ? '<div class="mx-fields">' + FIELDS.map(f => '<button class="mx-cb' + (draft.fields[f[0]] ? ' mx-on' : '') + '" data-fi="' + f[0] + '"><i></i>' + f[1] + '</button>').join('') + '</div>' : '') +
      '<button class="mx-fold' + (draft.open === 'adv' ? ' mx-open' : '') + '" data-fo="adv">Advanced' + ic('down') + '</button>' + (draft.open === 'adv' ? '<div class="mx-fields" style="grid-template-columns:1fr 1fr"><button class="mx-cb' + (s.nomedia ? ' mx-on' : '') + '" data-ad="nomedia"><i></i>Recognize .nomedia</button><button class="mx-cb' + (s.localHistory ? ' mx-on' : '') + '" data-ad="localHistory"><i></i>Local history</button></div>' : '');
    const render = () => { const b = $('#mxCard .mx-cbody'); if (b) { const top = b.scrollTop; b.innerHTML = html(); b.scrollTop = top; } };
    openCard('<div class="mx-cbody">' + html() + '</div>', { ok: () => { Object.assign(s, { viewMode: draft.viewMode, layout: draft.layout, sort: draft.sort, dir: draft.dir, fields: draft.fields }); save(); refresh(); }, onclick: e => {
      const t = e.target; const g = a => t.closest('[' + a + ']');
      if (g('data-vm')) draft.viewMode = g('data-vm').dataset.vm; else if (g('data-ly')) draft.layout = g('data-ly').dataset.ly; else if (g('data-so')) draft.sort = g('data-so').dataset.so; else if (g('data-di')) draft.dir = g('data-di').dataset.di;
      else if (g('data-fo')) { const k = g('data-fo').dataset.fo; draft.open = draft.open === k ? '' : k; } else if (g('data-fi')) { const k = g('data-fi').dataset.fi; draft.fields[k] = !draft.fields[k]; } else if (g('data-ad')) { const k = g('data-ad').dataset.ad; s[k] = !s[k]; save(); } else return;
      render(); } });
  }

  /* ───────── player bridge ───────── */
  function playList(list, id, o) {
    list = list.filter(Boolean); if (!list.length) return; const P = window.MxProPlayer; if (!P) return toast('Player not available');
    closeSheet(); closePop(); const under = st.screen === 'player' ? 'home' : st.screen; st.playUnder = under;
    go('player', under); P.open(ctx(), list, Math.max(0, list.findIndex(i => i.id === id)), o || {});
  }
  const ctx = () => ({ view, root: SCREENS.player, S, save, M, ic, I, toast, openCard, closeCard, openSheet, closeSheet, popover, closePop, radioDialog, inputDialog, confirmDialog, blobUrl, byId, hist: id => S.history[id] || (S.history[id] = { pos: 0, last: 0, done: false, dur: 0, subDelay: 0, audioTrack: 0, speed: 0 }), touch: id => { S.recents = [id].concat(S.recents.filter(x => x !== id)).slice(0, 30); save(); },
    pick, toggleFav, favs: () => S.favourites, addToPlaylist, bookmarks: id => S.bookmarks[id] || (S.bookmarks[id] = []), importMedia: importFiles, dbPut, addItem: async rec => { await dbPut(rec); LIB.push(rec); }, openSettingsTab: openDisplayPage, openSubPage: openSubtitlePage, displayHtml: t => displayHtml(t), bindDisplay: (r, t, f) => bindDisplay(r, t, f), exit: () => { const back = st.playUnder || 'home'; go(back === 'player' ? 'home' : back); if (back === 'home' || st.screen === 'home') renderHome(); else refresh(); }, onTime: () => {} });

  /* ───────── settings ───────── */
  const setEl = SCREENS.settings;
  const SICON = { list: 'sList', player: 'sPlayer', decoder: 'sDecoder', audio: 'sAudio', subtitle: 'sSub', general: 'sGeneral', development: 'sDev' };
  function openSettings() { setEl.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-s="back" aria-label="Back">' + ic('back') + '</button><h1>Settings</h1></div><div class="mx-sl">' + M.PAGE_ORDER.map(p => '<button data-sp="' + p + '">' + ic(SICON[p]) + M.SETTINGS_PAGES[p].title + '</button>').join('') + '<button data-sp="lang">' + ic('sLang') + 'App Language</button><p class="mx-backup-notice">Imported media stays on this device and is not included in backups. Settings and playback information may be backed up. Keep your original files separately.</p></div>'; go('settings', st.screen === 'player' ? 'player' : st.screen); st.setFrom = st.screen === 'settings' ? 'home' : st.screen; }
  setEl.addEventListener('click', e => { if (e.target.closest('[data-s="back"]')) return back(); const p = e.target.closest('[data-sp]'); if (p) { p.dataset.sp === 'lang' ? langDialog() : openSettingsPage(p.dataset.sp); } });
  const langDialog = () => radioDialog('App Language', M.LANGS.map(l => ({ v: l, l })), S.settings.lang, v => { S.settings.lang = v; save(); toast(v === 'System default' || v === 'English' ? 'Language updated' : 'Only English is bundled for now'); });
  function rowHtml(it) {
    if (it.type === 'head') return '<div class="mx-hd">' + esc(it.title) + '</div>';
    const v = S.settings[it.id];
    if (it.type === 'check') return '<button class="mx-row' + (it.disabled ? ' mx-dis' : '') + '" data-ck="' + it.id + '"><div><b>' + esc(it.title) + '</b>' + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</div><span class="mx-cb' + (v ? ' mx-on' : '') + '"><i></i></span></button>';
    let val = ''; if (it.kind === 'select') { const o = it.options.find(x => String(x.v) === String(v)); val = o ? o.l : ''; } else if (it.kind === 'number') val = (Number(v) || 0) + ' s'; else if (it.kind === 'text' && it.id === 'scanExt') val = '';
    const sub = it.id === 'appLang' ? S.settings.lang : it.sub;
    return '<button class="mx-row" data-ac="' + it.id + '"><div><b>' + esc(it.title) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + (val ? '<span class="mx-val">' + esc(val) + '</span>' : '') + '</div></button>';
  }
  function openSettingsPage(id) {
    const pg = M.SETTINGS_PAGES[id]; st.settingsPage = id;
    pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-g="back">' + ic('back') + '</button><h1>' + esc(pg.title) + '</h1></div><div class="mx-scroll"><div class="mx-sp">' + pg.items.map(rowHtml).join('') + '</div></div>'; go('page', 'settings'); st.pageBack = () => go('settings');
    pageScr.onclick = e => {
      if (e.target.closest('[data-g="back"]')) return st.pageBack(); const ck = e.target.closest('[data-ck]'); if (ck) { const id2 = ck.dataset.ck; S.settings[id2] = !S.settings[id2]; save(); ck.querySelector('.mx-cb').classList.toggle('mx-on', S.settings[id2]); return; }
      const ac = e.target.closest('[data-ac]'); if (ac) action(pg.items.find(x => x.id === ac.dataset.ac), () => openSettingsPage(id)); };
  }
  function action(it, redo) {
    const k = it.kind;
    if (k === 'select') return radioDialog(it.title, it.options, S.settings[it.id], v => { S.settings[it.id] = v; save(); redo(); });
    if (k === 'number') return inputDialog(it.title, S.settings[it.id] || 0, v => { S.settings[it.id] = Number(v) || 0; save(); redo(); }, { type: 'number' });
    if (k === 'text') return inputDialog(it.title, S.settings[it.id] || '', v => { S.settings[it.id] = v.trim(); save(); redo(); });
    if (k === 'display') return openDisplayPage(it.tab);
    if (k === 'subcustom') return openSubtitlePage();
    if (k === 'lang') return langDialog();
    if (k === 'folders') { const names = Array.from(new Set(LIB.map(i => i.folder))); if (!names.length) return toast('No folders yet'); const hid = new Set(S.settings.hiddenFolders || []); return openCard('<h3 style="margin-bottom:8px">Folders</h3><div class="mx-cbody">' + names.map(n => '<button class="mx-cb' + (hid.has(n) ? '' : ' mx-on') + '" data-fn="' + esc(n) + '" style="padding:12px 4px;width:100%"><i></i>' + esc(n) + '</button>').join('') + '</div>', { ok: () => { S.settings.hiddenFolders = names.filter(n => hid.has(n)); save(); refresh(); }, onclick: e => { const b = e.target.closest('[data-fn]'); if (b) { const n = b.dataset.fn; hid.has(n) ? hid.delete(n) : hid.add(n); b.classList.toggle('mx-on', !hid.has(n)); } } }); }
    if (k === 'info') return toast('Managed automatically on this device');
    if (k === 'clearHistory') return confirmDialog('Clear history?', 'Playback positions, recents and search history will be removed.', 'Clear', () => { S.history = {}; S.recents = []; save(); toast('History cleared'); });
    if (k === 'clearThumbs') return clearThumbs(); if (k === 'clearFonts') return toast('Font cache cleared');
    if (k === 'reset') return confirmDialog('Reset settings?', 'All settings return to their defaults. Your videos are not touched.', 'Reset', () => { S.settings = M.defaultSettings(); save(); applyTheme(); toast('Settings reset'); redo(); });
    if (k === 'export') { const blob = new Blob([JSON.stringify({ settings: S.settings, history: S.history, playlists: S.playlists, favourites: S.favourites, bookmarks: S.bookmarks, eq: S.eq })], { type: 'application/json' }); const a = doc0.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'mxpro-settings.json'; a.click(); return toast('Settings exported'); }
    if (k === 'import') return pick('application/json,.json', false, false, async f => { try { const raw = JSON.parse(await f[0].text()); S = M.normalizeState(Object.assign({}, S, raw)); save(); applyTheme(); toast('Settings imported'); redo(); } catch (_) { toast('That file is not a valid export'); } });
    if (k === 'log') return openCard('<h3>Log</h3><p style="margin-top:10px;font-size:13.5px;color:#c7c9ce">No events recorded.</p>', { cancel: false });
  }
  /* Display settings (Style / Screen / Controls / Navigation) — shared by the player sheet and Settings ▸ Player */
  function displayHtml(tab) {
    const d = S.settings.display; const cb = (key, label, on, attr) => '<button class="mx-cb' + (on ? ' mx-on' : '') + '" ' + attr + '><i></i>' + esc(label) + '</button>'; const sel = (key, label, opts) => '<div class="mx-dl"><span>' + label + '</span><select class="mx-sel" data-sel="' + key + '" style="flex:1">' + opts.map(o => '<option value="' + o[0] + '"' + (d[key] === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></div>';
    if (tab === 'style') return sel('preset', 'Preset', [['Default', 'Default'], ['Minimal', 'Minimal'], ['Classic', 'Classic']]) + '<div class="mx-dl"><span>Frame</span><i class="mx-sw8"></i></div><div class="mx-dl"><span>Controls</span><i class="mx-sw8 w"></i><i class="mx-sw8 b"></i></div><div class="mx-dl"><span>Progress bar</span><i class="mx-sw8 b"></i><select class="mx-sel" data-sel="progress"><option>Material</option><option>Classic</option></select></div>' + cb('', 'Place progress bar below buttons.', d.progressBelow, 'data-dk="progressBelow"');
    if (tab === 'screen') return sel('orientation', 'Orientation', [['video', 'Use video orientation'], ['auto', 'Auto rotate'], ['portrait', 'Portrait'], ['landscape', 'Landscape']]) + sel('fullscreen', 'Full Screen', [['auto', 'Auto Switch'], ['on', 'Always'], ['off', 'Never']]) + sel('softButtons', 'Soft buttons', [['auto', 'Auto hide'], ['show', 'Always show']]) +
      '<div class="mx-dl"><button class="mx-cb' + (d.brightnessOn ? ' mx-on' : '') + '" data-dk="brightnessOn"><i></i>Brightness</button><div class="mx-hs" data-hs="brightness"><i></i><u></u><b></b></div><span style="min-width:40px;text-align:right" data-bv>' + d.brightness + '%</span></div><div class="mx-hr"></div><div class="mx-gest">' + cb('', 'Elapsed time', d.elapsed, 'data-dk="elapsed"') + cb('', 'Battery/clock', d.clock, 'data-dk="clock"') + '</div><div class="mx-dl"><button class="mx-cb' + (d.cornerOn ? ' mx-on' : '') + '" data-dk="cornerOn"><i></i>Corner offset</button><div class="mx-hs" data-hs="cornerOffset"><i></i><u></u><b></b></div><span style="min-width:40px;text-align:right" data-bv>' + d.cornerOffset + '</span></div>' +
      '<div class="mx-gest" style="grid-template-columns:1fr">' + cb('', 'Screen rotation button', d.rotationBtn, 'data-dk="rotationBtn"') + cb('', 'Display battery/clock in title bar', d.titleClock, 'data-dk="titleClock"') + cb('', 'Show Remaining Time', d.remaining, 'data-dk="remaining"') + cb('', 'Keep Screen On', d.keepOn, 'data-dk="keepOn"') + cb('', 'Pause playback if obstructed by another window', d.pauseObstructed, 'data-dk="pauseObstructed"') + cb('', 'Show interface at the startup', d.showAtStart, 'data-dk="showAtStart"') + '</div>';
    if (tab === 'controls') return sel('touchAction', 'Touch action', [['toggle', 'Show/hide interface'], ['playpause', 'Play/Pause'], ['none', 'None']]) + sel('lockMode', 'Lock mode', [['lock', 'Lock'], ['kids', 'Kids lock']]) + '<div class="mx-dl" style="color:#fff">Gestures</div><div class="mx-gest">' + M.GESTURES.map(g => cb('', g[1], d.gestures[g[0]], 'data-dg="' + g[0] + '"')).join('') + '</div><div class="mx-dl" style="color:#fff">Quick Shortcuts</div><div class="mx-gest">' + M.SHORTCUTS.map(g => cb('', g[1], d.shortcuts[g[0]], 'data-ds="' + g[0] + '"')).join('') + '</div><div class="mx-dl"><span style="min-width:0;color:#fff">Interface auto hide</span><div class="mx-hs" data-hs="autoHide"><i></i><u></u><b></b></div><span style="min-width:56px;text-align:right" data-bv>' + d.autoHide.toFixed(1) + ' sec</span></div>' + cb('', 'Show interface when locked screen is touched', d.showWhenLocked, 'data-dk="showWhenLocked"');
    return '<div class="mx-dl"><span style="min-width:130px;color:#fff">Seek step</span><select class="mx-sel" data-sel="seekStep">' + [5, 10, 15, 20, 30].map(v => '<option value="' + v + '"' + (d.seekStep === v ? ' selected' : '') + '>' + v + ' seconds</option>').join('') + '</select></div>' + sel('ffStyle', 'Forward/backward buttons', [['seek', 'Seek in video'], ['skip', 'Skip to next/previous file']]);
  }
  function bindDisplay(root, tab, rerender) {
    const d = S.settings.display;
    root.onclick = e => { const k = e.target.closest('[data-dk]'), g = e.target.closest('[data-dg]'), s = e.target.closest('[data-ds]'); if (k) { d[k.dataset.dk] = !d[k.dataset.dk]; } else if (g) { d.gestures[g.dataset.dg] = !d.gestures[g.dataset.dg]; } else if (s) { d.shortcuts[s.dataset.ds] = !d.shortcuts[s.dataset.ds]; } else return; save(); rerender(); window.MxProPlayer?.applyDisplay?.(); };
    root.onchange = e => { const s = e.target.closest('[data-sel]'); if (!s) return; const v = s.value; d[s.dataset.sel] = s.dataset.sel === 'seekStep' ? Number(v) : v; save(); window.MxProPlayer?.applyDisplay?.(); };
    root.querySelectorAll('[data-hs]').forEach(h => { const key = h.dataset.hs; const lo = key === 'autoHide' ? 0.5 : key === 'cornerOffset' ? 0 : 5, hi = key === 'autoHide' ? 10 : key === 'cornerOffset' ? 50 : 100; const paint = () => { const f = (d[key] - lo) / (hi - lo); h.querySelector('u').style.width = f * 100 + '%'; h.querySelector('b').style.left = f * 100 + '%'; const bv = h.parentElement.querySelector('[data-bv]'); if (bv) bv.textContent = key === 'autoHide' ? d[key].toFixed(1) + ' sec' : key === 'cornerOffset' ? String(Math.round(d[key])) : Math.round(d[key]) + '%'; }; paint(); const mv = ev => { const r = h.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); d[key] = key === 'autoHide' ? Math.round((lo + f * (hi - lo)) * 2) / 2 : Math.round(lo + f * (hi - lo)); paint(); save(); window.MxProPlayer?.applyDisplay?.(); }; h.onpointerdown = ev => { h.setPointerCapture(ev.pointerId); mv(ev); h.onpointermove = mv; }; h.onpointerup = () => { h.onpointermove = null; }; });
  }
  function openDisplayPage(tab) {
    tab = tab || 'style'; const TABS = [['style', 'Style'], ['screen', 'Screen'], ['controls', 'Controls'], ['nav', 'Navigation']];
    const render = () => { pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-g="back">' + ic('back') + '</button><h1>Player</h1></div><div class="mx-dtabs" style="position:static;margin:0">' + TABS.map(t => '<button data-t="' + t[0] + '" class="' + (tab === t[0] ? 'mx-on' : '') + '">' + t[1] + '</button>').join('') + '</div><div class="mx-scroll" style="padding:8px 16px 80px" id="mxDisp">' + displayHtml(tab) + '</div>'; bindDisplay($('#mxDisp', pageScr), tab, render); };
    render(); go('page', st.screen === 'page' ? 'settings' : st.screen); st.pageBack = () => { go('settings'); };
    const base = pageScr.onclick; pageScr.addEventListener('click', function h(e) { const t = e.target.closest('[data-t]'); if (t) { tab = t.dataset.t; render(); } if (e.target.closest('[data-g="back"]')) { pageScr.removeEventListener('click', h); st.pageBack(); } });
  }
  function subHtml() {
    const s = S.settings.sub; const sw = c => '<i class="mx-sw8' + (c === '#ffffff' ? ' w' : '') + '" style="' + (c && c !== '#ffffff' ? 'background:' + c : '') + '"></i>';
    const sl = (key, label, lo, hi, unit) => '<div class="mx-dl"><span style="min-width:90px">' + label + '</span><div class="mx-hs" data-sub="' + key + '" data-lo="' + lo + '" data-hi="' + hi + '"><i></i><u></u><b></b></div><span style="min-width:48px;text-align:right" data-sv>' + s[key] + (unit || '') + '</span></div>';
    return '<h4 style="font-size:16px;font-weight:500;margin:14px 0 4px">Layout</h4><div class="mx-dl"><span style="min-width:90px">Alignment</span><select class="mx-sel" data-ss="align" style="flex:0 0 140px">' + ['left', 'center', 'right'].map(a => '<option value="' + a + '"' + (s.align === a ? ' selected' : '') + '>' + a[0].toUpperCase() + a.slice(1) + '</option>').join('') + '</select></div>' + sl('bottom', 'Bottom margins', 0, 100, '') +
      '<div class="mx-dl"><button class="mx-cb' + (s.bg ? ' mx-on' : '') + '" data-sk="bg"><i></i>Background</button>' + sw('') + '</div><button class="mx-cb' + (s.fit ? ' mx-on' : '') + '" data-sk="fit" style="padding:10px 2px"><i></i>Fit subtitles into video size</button><h4 style="font-size:16px;font-weight:500;margin:18px 0 4px">Text</h4>' +
      '<div class="mx-dl"><span style="min-width:90px">Font</span><select class="mx-sel" data-ss="font" style="flex:0 0 140px">' + ['Default', 'Serif', 'Monospace', 'Handwriting'].map(a => '<option' + (s.font === a ? ' selected' : '') + '>' + a + '</option>').join('') + '</select></div>' + sl('size', 'Size', 10, 60, '') + sl('scale', 'Scale', 50, 200, '%') +
      '<div class="mx-dl"><span style="min-width:90px">Color</span><input type="color" data-sc="color" value="' + s.color + '" style="width:40px;height:26px;border:0;background:none"><button class="mx-cb' + (s.bold ? ' mx-on' : '') + '" data-sk="bold" style="margin-left:14px"><i></i>Bold</button></div><div class="mx-dl"><button class="mx-cb' + (s.bgColorT ? ' mx-on' : '') + '" data-sk="bgColorT"><i></i>Background Color</button><input type="color" data-sc="bgColor" value="' + (s.bgColor || '#000000').slice(0, 7) + '" style="width:40px;height:26px;border:0;background:none"></div>' +
      '<h4 style="font-size:15px;color:var(--mx-link);font-weight:500;margin:20px 0 6px">Advanced</h4><div class="mx-gest" style="grid-template-columns:1fr">' + [['stroke', 'Improve stroke rendering'], ['shadow', 'Shadow'], ['fade', 'Fade out']].map(a => '<button class="mx-cb' + (s[a[0]] ? ' mx-on' : '') + '" data-sk="' + a[0] + '"><i></i>' + a[1] + '</button>').join('') + '</div>';
  }
  function bindSub(root, rerender) {
    const s = S.settings.sub;
    root.onclick = e => { const k = e.target.closest('[data-sk]'); if (!k) return; s[k.dataset.sk] = !s[k.dataset.sk]; save(); rerender(); window.MxProPlayer?.applyDisplay?.(); };
    root.onchange = e => { const a = e.target.closest('[data-ss]'), c = e.target.closest('[data-sc]'); if (a) s[a.dataset.ss] = a.value; if (c) s[c.dataset.sc] = c.dataset.sc === 'bgColor' ? c.value + '99' : c.value; save(); window.MxProPlayer?.applyDisplay?.(); };
    root.querySelectorAll('[data-sub]').forEach(h => { const key = h.dataset.sub, lo = +h.dataset.lo, hi = +h.dataset.hi; const paint = () => { const f = (s[key] - lo) / (hi - lo); h.querySelector('u').style.width = f * 100 + '%'; h.querySelector('b').style.left = f * 100 + '%'; h.parentElement.querySelector('[data-sv]').textContent = s[key] + (key === 'scale' ? '%' : ''); }; paint(); const mv = ev => { const r = h.getBoundingClientRect(); s[key] = Math.round(lo + Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * (hi - lo)); paint(); save(); window.MxProPlayer?.applyDisplay?.(); }; h.onpointerdown = ev => { h.setPointerCapture(ev.pointerId); mv(ev); h.onpointermove = mv; }; h.onpointerup = () => { h.onpointermove = null; }; });
  }
  function openSubtitlePage() {
    const render = () => { pageScr.innerHTML = '<div class="mx-bar mx-back"><button class="mx-ib" data-g="back">' + ic('back') + '</button><h1>Subtitles Customization</h1></div><div class="mx-scroll" style="padding:0 18px 80px" id="mxSub">' + subHtml() + '</div>'; bindSub($('#mxSub', pageScr), render); };
    render(); go('page', st.screen === 'page' ? 'settings' : st.screen); st.pageBack = () => go('settings');
    pageScr.addEventListener('click', function h(e) { if (e.target.closest('[data-g="back"]')) { pageScr.removeEventListener('click', h); st.pageBack(); } });
  }

  /* ───────── lifecycle ───────── */
  function back() {
    if (view.classList.contains('hidden')) return false;
    if (st.pop) { closePop(); return true; }
    if (st.card) { if (!st.card.modal) { st.card.cancelFn?.(); closeCard(); } return true; }
    if (st.sheet) { closeSheet(); return true; }
    if (st.screen === 'player') { const P = window.MxProPlayer; if (P && P.back()) return true; return true; }
    if (st.screen === 'page') { st.pageBack?.(); if (st.screen === 'page') go('settings'); return true; }
    if (st.screen === 'settings') { go(st.setFrom === 'player' ? 'player' : 'home'); if (st.screen === 'home') renderHome(); return true; }
    if (st.selecting) { exitSel(); return true; }
    if (st.screen === 'browse') { backBrowse(); return true; }
    if (st.tab !== 'local') { st.tab = 'local'; st.q = ''; renderHome(); return true; }
    return false;
  }
  async function open() {
    S = M.normalizeState(readJSON(KEY)); applyTheme(); closePop(); closeCard(); closeSheet(); st.selecting = false; st.picked.clear(); updateSel();
    if (st.screen !== 'player') { go('home'); st.tab = 'local'; }
    try { LIB = await dbAll(); } catch (_) { LIB = []; toast('Could not open the library'); }
    const gone = Date.now() - 30 * 86400000; const old = LIB.filter(i => i.deleted && i.deleted < gone); if (old.length) purge(old);
    if (st.screen === 'home') renderHome();
  }
  function close() { window.MxProPlayer?.close?.(); save(true); closePop(); closeCard(); closeSheet(); }
  window.addEventListener('pagehide', () => { window.MxProPlayer?.flush?.(); save(true); });
  window.ShytphoneMxPro = { open, close, back, _state: () => st, _store: () => S, _lib: () => LIB, importFiles, openSettings, play: (id, list) => playList(list || visible(), id, {}) };
  renderHome();
})();
